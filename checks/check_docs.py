"""Check rendered local links, image sources, fragments and old Markdown entry points."""
import ast
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids = set()
        self.urls = set()
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if values.get("id"):
            self.ids.add(values["id"])
        for attr in ("href", "src"):
            if values.get(attr):
                self.urls.add(values[attr])


def main():
    if not (SITE / "index.html").is_file():
        raise SystemExit("Build the site first with python -m mkdocs build --strict")
    pages = {f: Page(f) for f in SITE.rglob("*.html") if f.name != "404.html"}
    errors = []
    for path, page in pages.items():
        for url in sorted(page.urls):
            link = urlsplit(url)
            if link.scheme or link.netloc:
                continue
            target = (path.parent / unquote(link.path)).resolve() if link.path else path
            if target.is_dir():
                target /= "index.html"
            if not target.is_relative_to(SITE) or not target.is_file():
                errors.append(f"{path.relative_to(SITE)}: missing {url}")
            elif link.fragment and target in pages and unquote(link.fragment) not in pages[target].ids:
                errors.append(f"{path.relative_to(SITE)}: missing anchor {url}")
    sources = list((ROOT / "docs").rglob("*.md"))
    for source in sources:
        if SITE / source.relative_to(ROOT / "docs").with_suffix(".html") not in pages:
            errors.append(f"Missing compiled guide for {source}")
    for path in [ROOT / "README.md", *ROOT.glob("*/README.md"),
                 *ROOT.glob("ComfyUI-ImageViewer/docs/**/*.md"), *ROOT.glob("agentY/docs/**/*.md")]:
        for url in re.findall(r'\]\(([^)\s]+)\)', path.read_text(encoding="utf-8")):
            link = urlsplit(url)
            if link.path and not link.scheme and not link.netloc and not (path.parent / unquote(link.path)).exists():
                errors.append(f"{path.relative_to(ROOT)}: missing {url}")
    # Inspect the registration table without importing ComfyUI or GPU dependencies.
    tree = ast.parse((ROOT / "ComfyUI-SZToolset/nodes.py").read_text(encoding="utf-8"))
    mapping = next(n.value for n in tree.body if isinstance(n, ast.Assign)
                   and getattr(n.targets[0], "id", None) == "NODE_CLASS_MAPPINGS")
    registered = {ast.literal_eval(k) for k in mapping.keys}
    guide = (ROOT / "docs/tools.md").read_text(encoding="utf-8")
    documented = set(re.findall(r"^\| SZ[^|]+\| `(\w+)`", guide, re.MULTILINE))
    if registered != documented:
        errors.append(f"Check workflow IDs in tools.md: {sorted(registered ^ documented)}")
    index = json.loads((SITE / "search/search_index.json").read_text(encoding="utf-8"))
    indexed = {entry["location"].split("#")[0] for entry in index["docs"]}
    for page in pages:
        if page.relative_to(SITE).as_posix() not in indexed:
            errors.append(f"Missing search entry for {page.name}")
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Verified {len(pages)} pages, search index, local links, images and legacy paths.")


if __name__ == "__main__":
    main()
