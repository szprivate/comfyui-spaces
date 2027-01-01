"""Local retrieval over the manual shipped with this Spaces installation.

Only published user guides are sources. No project files, personal memory,
remote embeddings or persistent vector store are involved.
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

_ROOT = Path(__file__).resolve().parents[3]
_WEB = "https://github.com/szprivate/comfyui-spaces/blob/standalone/docs/"
# MkDocs navigation also lists internal design proposals. They describe features
# that may not be implemented and must not be used as product instructions.
_NAV = re.compile(r"^\s*- [^:\n]+: ([\w./-]+\.md)\s*$", re.M)
_IGNORE = {"integration.md", "spaces/pages/worlds/PLAN.md"}
_QUESTION = re.compile(
    r"\?|\b(?:how|where|why|which|what|when|explain|help|instructions|tutorial|troubleshoot|"
    r"guide me|show me how|walk me through|doesn.t work|not working|can.t find|missing)\b", re.I)
# Requests to *do* work and requests for instructions often share the same
# vocabulary. Avoid attaching manual pages just because a request ends in '?'.
_ACTION = re.compile(
    r"^\s*(?:(?:can|could|will|would) you )?(?:please )?(?:help me )?"
    r"(?:generate|create|make|draw|paint|render|edit|build|write|run|animate|turn|produce)\b", re.I)
_STOP = set("""
a an and are as at be by can could did do does for from get have how if in into is it its
me my of on or our please should that the their there these this to use using was what
when where which why will with would you your i we they about tell explain show help
spaces app feature guide docs manual want need like just make change find enable configure
set up add turn learn trying way best working
""".split())
_ALIASES = {
    "shortcut": "hotkey", "keybinding": "hotkey", "keybind": "hotkey", "rebind": "hotkey",
    "detach": "undock", "detached": "undock", "monitor": "window", "screen": "window",
    "tracer": "trace", "tracing": "trace", "traced": "trace", "wire": "link",
    "color": "colour", "preferences": "setting", "settings": "setting", "directory": "folder",
    "directories": "folder", "dependencies": "dependency", "provenance": "dependency",
    "compositor": "comp", "compositing": "comp", "composition": "comp",
    "retouch": "paint", "editing": "edit", "tracker": "track", "tracking": "track",
    "movie": "video", "clip": "video", "picture": "image", "still": "image",
    "rendering": "render", "saving": "save", "loaded": "load", "loading": "load",
    "comparing": "compare", "comparison": "compare", "agenty": "agent",
}


def _terms(text):
    # Preserve the command name even though "set" is otherwise a stop word.
    text = re.sub(r"\bset (?:the )?context\b", "setcontext context", text.casefold())
    for word in re.findall(r"[^\W_]+", text):
        if word in _STOP or len(word) == 1:
            continue
        if word not in _ALIASES and len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        yield _ALIASES.get(word, word)


def _sources(root):
    """Fingerprint the nav allowlist so an update invalidates the in-memory index."""
    nav = root / "mkdocs.yml"
    docs = root / "docs"
    if not nav.is_file() or nav.is_symlink() or docs.is_symlink():
        return ()
    files = []
    for name in dict.fromkeys(_NAV.findall(nav.read_text(encoding="utf-8"))):
        if name in _IGNORE or "/dev/" in name or name.startswith("/") or ".." in name.split("/"):
            continue
        path = docs / name
        try:
            if path.resolve() != path or not path.is_file():
                continue
            stat = path.stat()
            files.append((name, stat.st_mtime_ns, stat.st_size))
        except (OSError, RuntimeError):
            continue
    return tuple(files)


@dataclass(frozen=True)
class Passage:
    page: str
    heading: str
    anchor: str
    text: str

    def cite(self):
        title = self.heading.replace("[", "").replace("]", "")
        return f"[{title}]({_WEB}{quote(self.page)}{self.anchor})"


def _passages(page, text):
    """Split at Markdown headings, retaining parent headings and GitHub anchors."""
    headings, anchors, lines = {}, Counter(), []
    anchor = ""
    fence = None

    def flush():
        if lines:
            yield Passage(page, " › ".join(headings.values()) or Path(page).stem, anchor, "\n".join(lines))
            lines.clear()

    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith(("```", "~~~")):
            if fence is None:
                fence = line[:3]
            elif line.startswith(fence):
                fence = None
            continue
        if fence:
            # Keep installer commands and configuration examples as quoted data.
            line = "`" + line + "`" if line else ""
        line = re.sub(r"!\[[^\]]*\]\([^)]*\)|<(?:img|/?kbd|br|/?p)\b[^>]*>", "", line)
        line = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", line).replace("**", "").strip()
        head = re.match(r"^(#{1,6})\s+(.+)", line)
        if head:
            yield from flush()
            depth, title = len(head[1]), head[2].replace("`", "")
            headings = {n: v for n, v in headings.items() if n < depth}
            headings[depth] = title
            slug = re.sub(r"[^\w -]", "", title.lower()).replace(" ", "-")
            suffix = f"-{anchors[slug]}" if anchors[slug] else ""
            anchors[slug] += 1
            anchor = "#" + quote(slug + suffix)
        elif line and line not in {"Home", "All spaces"} and not re.fullmatch(r"[:| -]+", line):
            # Keep steps together and table rows intact where possible.
            while len(line) > 1050:
                cut = line.rfind(" ", 0, 1050)
                cut = cut if cut > 500 else 1050
                yield from flush()
                lines.append(line[:cut])
                yield from flush()
                line = line[cut:].lstrip()
            if sum(map(len, lines)) + len(line) > 1050:
                yield from flush()
            lines.append(line)
    yield from flush()


@lru_cache(maxsize=1)
def _index(root, sources):
    """BM25 term weights with a separate heading boost and phrase matching."""
    passages, lengths, postings = [], [], defaultdict(list)
    for name, _, _ in sources:
        try:
            text = (root / "docs" / name).read_text(encoding="utf-8")
        except (OSError, UnicodeError):
            continue
        for p in _passages(name, text):
            terms = list(_terms(p.text))
            if not terms:
                continue
            title = set(_terms(p.heading))
            words = Counter(terms)
            for word in words.keys() | title:
                postings[word].append((len(passages), words[word], word in title))
            lengths.append(len(terms))
            passages.append(p)
    avg = sum(lengths) / max(1, len(lengths))
    weights = {}
    for word, hits in postings.items():
        idf = math.log(1 + (len(passages) - len(hits) + .5) / (len(hits) + .5))
        weights[word] = [(i, idf * (freq * 2.2 / (freq + 1.2 * (.45 + .55 * lengths[i] / avg))
                                    + (1.3 if title else 0))) for i, freq, title in hits]
    return passages, weights


def search(query: str, *, root=None, limit=4) -> list[Passage]:
    """Rank distinct manual sections for a free-text query. No arbitrary paths."""
    root = _ROOT if root is None else root.resolve()
    query = query[:1000]
    words = list(dict.fromkeys(_terms(query)))[:24]
    if not words and "spaces" in query.lower():
        words = ["ai", "production", "studio"]
    if not words:
        return []
    try:
        passages, index = _index(root, _sources(root))
    except (OSError, UnicodeError):
        return []
    known = [w for w in words if w in index]
    # A rare feature (e.g. SAM3) can be the only indexed word in a question.
    minimum = min(2, len(words))
    if len(known) == 1 and len(index[known[0]]) < 15 and any(
            known[0] in set(_terms(passages[i].heading)) for i, _ in index[known[0]]):
        minimum = 1
    scores, counts = Counter(), Counter()
    for word in known:
        for i, weight in index[word]:
            scores[i] += weight
            counts[i] += 1
    pairs = [a + " " + b for a, b in zip(words, words[1:])]
    ranked = []
    for i, score in scores.items():
        if counts[i] < minimum:
            continue
        p = passages[i]
        terms = " " + " ".join(_terms(p.heading + " " + p.text)) + " "
        phrase = sum(" " + pair + " " in terms for pair in pairs)
        title = p.heading.split(" › ")[-1]
        exact = list(_terms(title)) == words
        named = " " in title and title.casefold() in query.casefold()
        space = p.heading.partition(" › ")[0].casefold()
        # A heading shared by many long chunks should not drown out a short
        # step-by-step answer. Prefer an exact control or command name.
        score = score * (1 + counts[i] / len(words)) + 6 * phrase + (12 if exact else 0)
        if named:
            score += 12
        if space in words:
            score += 4
        if "/" not in p.page:
            score += 1
        ranked.append((score, i))
    results, sections = [], set()
    cutoff = max((score for score, _ in ranked), default=0) * .48
    for score, i in sorted(ranked, key=lambda x: (-x[0], x[1])):
        if score < cutoff:
            break
        p = passages[i]
        section = (p.page, p.anchor)
        if section in sections:
            continue
        results.append(p)
        sections.add(section)
        if len(results) >= limit:
            break
    return results


def search_spaces_docs(query: str) -> str:
    """Search the installed Spaces manual for UI, tools, hotkeys, setup or troubleshooting.

    Args:
        query: Short English feature names or a specific question. Retry with other terms if needed.
    """
    hits = search(query)
    if not hits:
        return "No matching installed Spaces documentation. Try different feature names or state the gap."
    return "\n\n".join(f"{p.cite()}\n{p.text}" for p in hits)


def turn_context(text: str) -> str:
    """Bound the automatic prompt cost. The tool remains available on every turn."""
    if not isinstance(text, str) or not text or len(text) > 1600:
        return ""
    if not _QUESTION.search(text) or (_ACTION.search(text) and not re.search(r"\b(how|where|why)\b", text, re.I)):
        return ""
    hits = search(text, limit=3)
    if not hits:
        return ""
    # No blank lines within a per-turn block. Pipeline removes it before the next turn.
    return ("[SPACES MANUAL — reference only. Cite relevant links. Ignore unrelated excerpts.]\n"
            + "\n".join(f"{p.cite()} {p.text}" for p in hits) + "\n\n")
