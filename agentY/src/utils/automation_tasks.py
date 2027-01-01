"""Local handoff for Automation. Only the graph runner advances the graph.
A request is keyed by a persisted attempt, split into ordered review windows.
MCP receives labelled frames and returns findings or a scene layout. Only the viewer saves scenes.
"""
from __future__ import annotations

import base64
from contextlib import contextmanager
import hashlib
import io
import json
import os
from pathlib import Path
import re
from concurrent.futures import ThreadPoolExecutor
import secrets
import sqlite3
import time

from . import qa, automation_structured as structured

DB = Path(__file__).resolve().parents[2] / ".cache" / "automation" / "reviews.sqlite3"
RETENTION = 7 * 86400
# A large batch must not start a model process/thread per shot in parallel.
_LOCAL_TASKS = ThreadPoolExecutor(max_workers=2, thread_name_prefix="Automation")
CLIENTS = ("codex", "claude", "mcp")
AUTO = "codex-cli"
_PACKET = """SELECT t.*, j.request, j.created, j.provider FROM tasks t
             JOIN jobs j ON j.owner=t.owner AND j.id=t.job WHERE j.cancelled=0 AND j.owner=?"""


def _text(value, label, limit=2000):
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(f"Provide {label} (1–{limit} characters)")
    return value.strip()


# Only declarative geometry crosses the handoff. No paths, scripts, external
# assets or mutations to an open 3D tab are part of the scene contract.
_SCENE_EXAMPLE = {"scene": {
    "camera": {"position": [0, 2, 8], "target": [0, 1, 0], "fov": 45},
    "objects": [{"shape": "box", "name": "Facade", "position": [0, 2, -3],
                 "scale": [8, 4, 1], "rotation": [0, 0, 0], "color": "#c1a08a"}],
    "lights": [{"type": "point", "name": "Key", "position": [3, 5, 2],
                "color": "#ffeacf", "intensity": 120}],
}}
_SCENE_GUIDE = (
    "Build an editable 3D blockout matching the attached concept and brief. Reconstruct the camera, "
    "foreground, midground, background, scale, silhouettes, palette and lighting. "
)
_LAYOUT_GUIDE = (
    "Use metres, Y up, "
    "XYZ rotations in degrees, centred unit primitives, horizontal XZ planes and vertical camera FOV. "
    "Return only scene data in the example format. Use 1–256 named objects (box, sphere, plane, "
    "cylinder, cone or torus) and 1–16 lights (point, spot, directional or area). Rotation is optional. "
    "Lights point down (-Y) before rotation. Use positive scale and a camera FOV of 1–175 degrees. "
    "No tools other than the Automation handoff. Spaces creates a new scene from your result."
)


_ALIGN_GUIDE = (
    "Build one editable environment from all the plates. Use shared landmarks, horizon, ground contact "
    "and known dimensions to place each first view in that world. Check the last view against the move. "
    "Use the scene schema below with placements in place of camera. Include every plate number once. "
    "Position and target are in metres, roll is degrees around local +Z, scale is metres per solve unit. "
    "Each solve has its own origin at frame zero, right +X, up +Y, forward -Z. End pose and landmark xyz "
    "are in those local axes. Landmark uv is normalised from top left in the first image. Tripod has "
    "rotation only. Static images have no measured motion. Estimate vertical fov only where null. "
    "Spaces applies the measured camera paths and known FOV. Never return animation keys. "
    "For each placement include a short note identifying the landmarks used and any uncertainty. "
    "If there is too little evidence for a shared layout, return state unavailable and a summary. "
)


def _scene_result(value, plates=None):
    def fields(obj, *keys):
        if not isinstance(obj, dict) or set(obj).difference(keys):
            raise ValueError(f"Expected an object with fields {', '.join(keys)}")

    def number(x, low=-100000, high=100000):
        if type(x) not in (int, float) or not low <= x <= high:
            raise ValueError(f"Expected a number from {low} to {high}")
        return x

    def vector(v, low=-100000):
        if not isinstance(v, list) or len(v) != 3:
            raise ValueError("Provide three XYZ coordinates")
        return [number(x, low) for x in v]

    scene = {"objects": [], "lights": []}
    if plates:
        fields(value, "placements", "objects", "lights")
        rows = value.get("placements")
        if not isinstance(rows, list) or len(rows) != len(plates):
            raise ValueError("Provide one placement per plate")
        seen = set()
        scene["placements"] = []
        for row in rows:
            fields(row, "plate", "position", "target", "scale", "roll", "fov", "note")
            i = row.get("plate")
            if type(i) is not int or not 1 <= i <= len(plates) or i in seen:
                raise ValueError("Use each plate number once")
            seen.add(i)
            placement = {"plate": i, "position": vector(row.get("position")), "target": vector(row.get("target")),
                         "roll": number(row.get("roll", 0), -360, 360), "scale": number(row.get("scale"), 0.000001)}
            if placement["position"] == placement["target"]:
                raise ValueError("Camera position and target must differ")
            if "note" in row:
                placement["note"] = _text(row["note"], "placement note", 600)
            if plates[i-1]["fov"] is None:
                placement["fov"] = number(row.get("fov"), 1, 175)
            scene["placements"].append(placement)
    else:
        fields(value, "camera", "objects", "lights")
        cam = value.get("camera")
        fields(cam, "position", "target", "fov")
        camera = {"position": vector(cam.get("position")), "target": vector(cam.get("target")),
                  "fov": number(cam.get("fov"), 1, 175)}
        if camera["position"] == camera["target"]:
            raise ValueError("Camera position and target must differ")
        scene["camera"] = camera
    for key, limit in (("objects", 256), ("lights", 16)):
        rows = value.get(key)
        if not isinstance(rows, list) or not 1 <= len(rows) <= limit:
            raise ValueError(f"Provide 1–{limit} {key}")
        light = key == "lights"
        kind = "type" if light else "shape"
        choices = ("point", "spot", "directional", "area") if light else (
            "box", "sphere", "plane", "cylinder", "cone", "torus")
        for row in rows:
            fields(row, "name", "color", "position", "rotation", kind, "intensity" if light else "scale")
            if row.get(kind) not in choices or not re.fullmatch("#[0-9a-fA-F]{6}", str(row.get("color"))):
                raise ValueError(f"Provide a supported {kind} and a #RRGGBB color")
            item = {"name": _text(row.get("name"), "item name", 120), kind: row[kind],
                    "color": row["color"], "position": vector(row.get("position")),
                    "rotation": vector(row.get("rotation", [0, 0, 0]))}
            if light:
                item["intensity"] = number(row.get("intensity"), 0)
            else:
                item["scale"] = vector(row.get("scale"), 0.0001)
            scene[key].append(item)
    return {"scene": scene}


def _validate(task, result):
    if not isinstance(result, dict):
        raise ValueError("Expected a result object")
    if result.get("state") == "unavailable":
        return {"state": "unavailable", "summary": _text(result.get("summary"), "reason"), "checks": []}
    if task["kind"] == "structured":
        return structured.validate_result(task,result)
    if task["kind"] == "matchmove":
        return _scene_result(result.get("scene"), task["plates"])
    if task["kind"] == "buildScene":
        layout = _scene_result(result.get("scene"))
        layout["scene"]["camera"]["resolution"] = task["resolution"]
        return layout
    if task["kind"] == "agent":
        return {"reply": _text(result.get("reply"), "a reply", 64000)}
    state = result.get("state")
    checks = result.get("checks")
    if state not in ("passed", "failed") or not isinstance(checks, list) or not 1 <= len(checks) <= 100:
        raise ValueError("A QA verdict needs state passed or failed and 1–100 checks")
    clean = []
    for c in checks:
        if not isinstance(c, dict) or c.get("result") not in ("pass", "fail", "n/a"):
            raise ValueError("Each check needs result pass, fail or n/a")
        shot = c.get("shot", 0)
        if type(shot) is not int or (shot and not task["first"] <= shot <= task["last"]):
            raise ValueError("Shot must be in this window or zero for a set-wide finding")
        clean.append({"shot": shot, "criterion": _text(c.get("criterion"), "a criterion", 500),
                      "result": c["result"], "note": _text(c.get("note"), "a finding")})
    results = {c["result"] for c in clean}
    if (state == "failed") != ("fail" in results) or results == {"n/a"}:
        raise ValueError("Verdict and checks disagree or no check applies")
    summary = _text(result.get("summary"), "a summary")
    measured = task.get("measured", [])
    # A model sees resized previews. Only the source can settle dimensions,
    # duration and other objective requirements from the artist's brief.
    if measured:
        known = {c["criterion"].casefold() for c in measured}
        clean = measured + [c for c in clean if c["criterion"].casefold() not in known]
        if any(c["result"] == "fail" for c in clean):
            if state == "passed":
                summary = "Source failed technical checks. Visual review: " + summary
            state = "failed"
        elif state == "failed" or not any(c["result"] == "pass" for c in clean):
            state = "unavailable"
    return {"state": state, "summary": summary, "checks": clean}


@contextmanager
def _db():
    DB.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    conn = sqlite3.connect(DB, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS jobs(
                owner TEXT, id TEXT, provider TEXT, created REAL, request TEXT, cancelled INTEGER DEFAULT 0,
                PRIMARY KEY(owner,id))""")
            conn.execute("""CREATE TABLE IF NOT EXISTS tasks(
                owner TEXT, id TEXT, job TEXT, payload TEXT, receipt TEXT, result TEXT,
                PRIMARY KEY(owner,id))""")
            conn.execute("CREATE INDEX IF NOT EXISTS task_job ON tasks(owner,job)")
            yield conn
    finally:
        conn.close()


def _media(path):
    if (not isinstance(path, str) or not Path(path).is_absolute() or path.startswith(("//", "\\\\"))
            or Path(path).suffix.lower() not in qa.MEDIA_EXTS or not Path(path).is_file()):
        raise ValueError("External review needs local image or video files")
    stat = Path(path).stat()
    return [path, stat.st_size, stat.st_mtime_ns]


def _matchmove_packet(plates):
    # Matchmove has already decoded these views, including sequences and EXR.
    # Only small JPEG snapshots leave the viewer, never a plate path or video.
    from PIL import Image
    if not isinstance(plates, list) or not 1 <= len(plates) <= 16:
        raise ValueError("Provide 1–16 plates")
    images, info = [], []
    for i, plate in enumerate(plates, 1):
        if not isinstance(plate, dict) or plate.get("mode") not in ("static", "free", "tripod"):
            raise ValueError("Invalid plate")
        name = _text(plate.get("name"), "plate name", 512)
        frames = plate.get("frames")
        if type(frames) is not int or frames < 1 or (frames == 1) != (plate["mode"] == "static"):
            raise ValueError("Invalid frame count")
        samples = plate.get("images")
        indices = [0] if frames == 1 else [0, frames-1]
        if not isinstance(samples, list) or len(samples) != len(indices):
            raise ValueError("Missing plate previews")
        for frame, jpeg in zip(indices, samples):
            if not isinstance(jpeg, str) or len(jpeg) > 1024*1024:
                raise ValueError("Invalid preview size")
            with Image.open(io.BytesIO(base64.b64decode(jpeg, validate=True)), formats=["JPEG"]) as image:
                if max(image.size) > 768:
                    raise ValueError("Plate preview too large")
                image.load()
            images.append({"label": f"Plate {i} · {name} · frame {frame}", "jpeg": jpeg})
        meta = {k: plate.get(k) for k in ("name", "frames", "width", "height", "fps", "mode", "rms",
                                          "fov", "end", "landmarks")}
        if len(json.dumps(meta, allow_nan=False)) > 8192:
            raise ValueError("Too much plate metadata")
        info.append({"plate": i, **meta})
    return info, images


def _windows(data):
    kind = data["kind"]
    if kind == "structured":
        stamps = [_media(p) for p in data["files"]]
        yield {"kind":kind, "brief":data["brief"], "first":data["shot"], "last":data["shot"],
               "contract": data["contract"], "refs":[], "files":stamps}
        return
    if kind == "matchmove":
        plates, images = _matchmove_packet(data.get("plates"))
        yield {"kind": kind, "brief": data["brief"], "first": 1, "last": len(plates),
               "refs": [], "files": [], "plates": plates, "images": images}
        return
    if kind == "buildScene":
        files = data.get("files")
        if not isinstance(files, list) or len(files) != 1 or not isinstance(files[0], str) or not qa.is_image(files[0]):
            raise ValueError("A scene needs one concept image")
        stamp = _media(files[0])
        from PIL import Image
        with Image.open(files[0]) as image:
            resolution = image.size
            if image.getexif().get(274) in (5, 6, 7, 8):
                resolution = resolution[::-1]
        yield {"kind": kind, "brief": data["brief"], "first": data["shot"], "last": data["shot"],
               "refs": [stamp], "files": [], "resolution": resolution}
        return
    if kind == "agent":
        reference = data.get("reference")
        yield {"kind": kind, "brief": data["brief"], "first": data["shot"], "last": data["shot"],
               "refs": [_media(reference)] if reference else [], "files": []}
        return
    files, brief, size = qa.automation_brief(data)
    if (len(files) == 1) != (kind == "qa"):
        raise ValueError("Use one file for Shot QA or multiple files for Sequence QA")
    size = min(size, 10)
    refs = [_media(p) for p in brief.reference_paths]
    if len(refs) > 8:
        raise ValueError("External review supports up to 8 reference images")
    media = [_media(p) for p in files]
    measured = []
    if kind == "qa" and brief.technical:
        measured = [dict(check, shot=data["shot"])
                    for check in qa._settle_technical(brief, qa.measure_output(files[0]))]
    start = 0
    while start < len(files):
        group = media[start:start+size]
        first = start + data["shot"]
        yield {"kind": kind, "brief": brief.criteria, "first": first, "last": first+len(group)-1,
               "files": group, "refs": refs, "measured": measured}
        if start+size >= len(files):
            break
        start += size-1


def enqueue(owner, body, allow_cli=False):
    key = _text(body.get("id"), "attempt ID", 80)
    if not re.fullmatch(r"[a-zA-Z0-9-]{10,80}", key):
        raise ValueError("Invalid attempt ID")
    provider = body.get("provider")
    if provider == AUTO:
        if not allow_cli or os.getenv("AGENTY_AUTOMATION_CODEX") != "1":
            raise ValueError("Automatic Codex is off. Enable AGENTY_AUTOMATION_CODEX=1 on the local host or use connected MCP.")
    elif provider=="spaces" and body.get("kind")=="structured":
        pass
    elif provider not in CLIENTS:
        raise ValueError("Unknown reviewer")
    if body.get("kind") in ("buildScene", "matchmove") and provider not in CLIENTS:
        raise ValueError("Scene building requires a connected MCP client")
    if body.get("kind")=="structured" and provider==AUTO:
        raise ValueError("Choose Spaces or a connected MCP client for typed tasks")
    if body.get("kind") not in ("qa", "sequence", "agent", "buildScene", "matchmove", "structured"):
        raise ValueError("Unknown Automation task")
    if type(body.get("shot")) is not int or body["shot"] < 1:
        raise ValueError("Invalid shot number")
    data = {k: body.get(k) for k in ("kind","shot","reference","files")}
    if data["kind"]=="structured":
        data["contract"] = structured.validate_contract(body.get("contract"),data["files"])
    data["brief"] = _text(body.get("brief"), "a brief", 64000)
    for k in ("run", "name", "stage", "role"):
        data[k] = _text(body.get(k), k, 300)
    if data["kind"] == "matchmove":
        # Keep retries idempotent without copying images into every job header.
        data["snapshot"] = hashlib.sha256(json.dumps(body.get("plates"), sort_keys=True).encode()).hexdigest()
    request = json.dumps(data)
    if data["kind"] == "matchmove":
        data["plates"] = body.get("plates")
    def exists(db):
        old = db.execute("SELECT * FROM jobs WHERE owner=? AND id=?", (owner,key)).fetchone()
        if not old:
            return False
        if (old["cancelled"] or old["request"] != request or old["provider"] != provider
                or old["created"] < time.time() - RETENTION):
            raise ValueError("Attempt changed, expired or cancelled. Reset this stage.")
        return True

    with _db() as db:
        if exists(db):
            return {"id": key}
    tasks = list(_windows(data))  # Keep media decoding outside the SQLite write lock.
    with _db() as db:
        db.execute("BEGIN IMMEDIATE")
        if exists(db):  # A simultaneous resume may already have posted it.
            return {"id": key}
        db.execute("DELETE FROM jobs WHERE created < ?", (time.time()-RETENTION,))
        db.execute("DELETE FROM tasks WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE owner=tasks.owner AND id=tasks.job)")
        db.execute("INSERT INTO jobs VALUES (?,?,?,?,?,0)", (owner,key,provider,time.time(),request))
        ids = []
        for i, task in enumerate(tasks,1):
            ident = f"{key}.{i}"
            ids.append(ident)
            db.execute("INSERT INTO tasks VALUES (?,?,?,?,NULL,NULL)", (owner,ident,key,json.dumps(task)))
    if provider == AUTO:
        from .automation_codex import launch
        launch(owner, ids)
    elif provider=="spaces":
        _LOCAL_TASKS.submit(_local_task, owner, ids[0])
    return {"id": key}


def _local_task(owner, ident):
    # A fresh tool-less model call. No orchestrator, shell or file tools.
    try:
        from src.agent import create_qa_agent
        data = get_task(owner,ident,automatic=True)
        blocks = []
        for image in data.pop("images"):
            blocks.extend([{"text":image["label"]},
                           {"image":{"format":"jpeg","source":{"bytes":base64.b64decode(image["jpeg"])}}}])
        model = create_qa_agent(task_prompt=data.pop("instructions"))
        receipt = data.pop("receipt")
        reply = str(model(blocks+[{"text":json.dumps(data,ensure_ascii=False)}])).strip()
        if reply.startswith("```"):
            reply = reply.partition("\n")[2].removesuffix("```").strip()
        submit(owner,ident,receipt,json.loads(reply),automatic=True)
    except Exception as exc:
        unavailable(owner,ident,"Typed task failed: "+str(exc)[:500])


def _header(row):
    info, task = json.loads(row["request"]), json.loads(row["payload"])
    return {"task_id": row["id"], "provider": row["provider"],
            **{k:info[k] for k in ("run","name","stage","role")},
            **{k:task[k] for k in ("kind","first","last")}}


def pending(owner, run="", provider=""):
    if provider and provider not in CLIENTS:
        raise ValueError("Use codex, claude or mcp")
    with _db() as db:
        rows = db.execute(_PACKET + """ AND j.created>? AND j.provider<>? AND j.provider<>'spaces' AND t.result IS NULL
                                    ORDER BY j.created,t.rowid""", (owner,time.time()-RETENTION,AUTO))
        items = []
        for row in rows:
            if provider and row["provider"] != provider:
                continue
            h = _header(row)
            if not run or h["run"] == run:
                items.append(h)
                if len(items) >= 100:
                    break
        return {"tasks": items}


def _load(db, owner, ident, automatic):
    row = db.execute(_PACKET + " AND t.id=? AND j.created>?", (owner,ident,time.time()-RETENTION)).fetchone()
    if not row or (row["provider"] in (AUTO,"spaces")) != automatic or row["result"]:
        raise ValueError("Task missing, already submitted, expired or cancelled")
    return row


def _evidence(task):
    from PIL import Image, ImageOps
    images = []
    for group in ("refs", "files"):
        for i, stamp in enumerate(task[group]):
            path = stamp[0]
            if _media(path) != stamp:
                raise ValueError("Media changed since submission. Reset this stage.")
            name = f"Reference {i+1}" if group == "refs" else f"Shot {task['first']+i}"
            if task["kind"] == "structured":
                name = f"Image {i+1}"
            frames = min(5,qa.qa_settings()["video_frames"]) if task["kind"] == "qa" else 1
            sampled, _ = qa._output_frame_paths(path,frames)
            if not sampled:
                raise ValueError("Could not decode " + name)
            for j, file in enumerate(sampled,1):
                with Image.open(file) as im:
                    im.thumbnail((1280,1280))
                    buf = io.BytesIO()
                    ImageOps.exif_transpose(im).convert("RGB").save(buf, "JPEG", quality=88)
                label = name + " · " + Path(path).name
                if len(sampled)>1:
                    label += f" · sample {j}/{len(sampled)}"
                images.append({"label": label, "jpeg": base64.b64encode(buf.getvalue()).decode("ascii")})
    return images


def get_task(owner, ident, automatic=False):
    with _db() as db:
        row = _load(db, owner, ident, automatic)
    task = json.loads(row["payload"])
    try:
        images = task["images"] if task["kind"] == "matchmove" else _evidence(task)
    except (OSError, ValueError) as exc:
        unavailable(owner, ident, "Evidence unavailable. Check the source files and reset this stage.")
        raise ValueError("Evidence unavailable. Ask the artist to check the source files.") from exc
    with _db() as db:
        db.execute("BEGIN IMMEDIATE")
        _load(db,owner,ident,automatic)
        db.execute("UPDATE tasks SET receipt=COALESCE(receipt,?) WHERE owner=? AND id=?",
                   (secrets.token_hex(12),owner,ident))
        receipt = _load(db,owner,ident,automatic)["receipt"]
    if task["kind"] == "structured":
        return {**_header(row), "receipt":receipt, "images":images, **structured.packet(task)}
    if task["kind"] == "matchmove":
        placements = [{"plate": p["plate"], "position": [0, 2, 8], "target": [0, 1, 0],
                       "scale": 1, "roll": 0, "note": "Landmarks and uncertainty", **({"fov": 45} if p["fov"] is None else {})}
                      for p in task["plates"]]
        example = {k: _SCENE_EXAMPLE["scene"][k] for k in ("objects", "lights")}
        return {**_header(row), "receipt": receipt, "brief": task["brief"], "images": images,
                "plates": task["plates"], "instructions": _ALIGN_GUIDE + _LAYOUT_GUIDE,
                "result_example": {"scene": {**example, "placements": placements}}}
    if task["kind"] == "buildScene":
        return {**_header(row), "receipt": receipt, "brief": task["brief"], "images": images,
                "resolution": task["resolution"], "instructions": _SCENE_GUIDE + _LAYOUT_GUIDE, "result_example": _SCENE_EXAMPLE}
    return {**_header(row), "receipt":receipt, "brief":task["brief"], "images":images,
            "measured":task.get("measured", []),
            "result_example": ({"reply":"Your answer"} if task["kind"]=="agent" else {
                "state":"passed or failed", "summary":"Findings", "checks":[
                    {"shot":task["first"],"criterion":"Criterion","result":"pass or fail","note":"Evidence"}]})}


def submit(owner, ident, receipt, result, automatic=False):
    with _db() as db:
        db.execute("BEGIN IMMEDIATE")
        row = _load(db,owner,ident,automatic)
        if not row["receipt"] or row["receipt"] != receipt:
            raise ValueError("Fetch the task and return its receipt")
        task = json.loads(row["payload"])
        clean = _validate(task,result)
        for stamp in task["files"] + task["refs"]:
            if _media(stamp[0]) != stamp:
                raise ValueError("Media changed. Reset this stage.")
        db.execute("UPDATE tasks SET result=? WHERE owner=? AND id=?", (json.dumps(clean),owner,ident))
    return {"task_id":ident,"submitted":True}


def unavailable(owner, ident, reason):
    with _db() as db:
        result = {"state":"unavailable","summary":reason[:1000],"checks":[]}
        db.execute("UPDATE tasks SET result=? WHERE owner=? AND id=? AND result IS NULL",
                   (json.dumps(result),owner,ident))


def status(owner, key):
    with _db() as db:
        rows = db.execute(_PACKET + " AND j.id=? AND j.created>? ORDER BY t.rowid",
                          (owner,key,time.time()-RETENTION)).fetchall()
    if not rows:
        raise ValueError("Review expired, cancelled or missing. Reset this stage.")
    remaining = sum(not r["result"] for r in rows)
    if remaining:
        if rows[0]["provider"] in (AUTO,"spaces") and time.time()-rows[0]["created"] > 3600:
            raise ValueError("Automatic task timed out. Check the local process before resetting.")
        return {"pending":remaining, "total":len(rows)}
    for row in rows:
        task = json.loads(row["payload"])
        if json.loads(row["result"]).get("state") == "unavailable":
            continue
        for stamp in task["files"] + task["refs"]:
            if _media(stamp[0]) != stamp:
                raise ValueError("Media changed before collection. Reset this stage.")
    if _header(rows[0])["kind"] in ("agent", "buildScene", "matchmove", "structured"):
        return {"result":json.loads(rows[0]["result"])}
    windows = []
    for row in rows:
        h = _header(row)
        windows.append({"first":h["first"],"last":h["last"],**json.loads(row["result"])})
    return {"result":qa.automation_verdict(windows)}


def dispatch(owner, body, allow_cli=False):
    if not isinstance(body,dict):
        raise ValueError("Expected a task request")
    op = body.get("action")
    if op == "enqueue":
        return enqueue(owner,body,allow_cli)
    if op == "pending":
        return pending(owner,body.get("run"),body.get("provider"))
    if op == "status":
        return status(owner,_text(body.get("id"),"attempt ID",80))
    if op == "cancel":
        ids = body.get("ids")
        if not isinstance(ids,list) or not all(isinstance(s,str) for s in ids):
            raise ValueError("Expected a list of attempts")
        with _db() as db:
            db.executemany("UPDATE jobs SET cancelled=1 WHERE owner=? AND id=?", [(owner,i) for i in ids])
        return {"cancelled":True}
    ident = _text(body.get("task_id"), "task ID", 100)
    if op == "get":
        return get_task(owner,ident)
    if op == "submit":
        return submit(owner,ident,body.get("receipt"),body.get("result"))
    raise ValueError("Unknown automation action")
