from pathlib import Path

MOVIES = {"mp4", "mov", "mkv", "webm", "avi", "m4v"}
MEDIA_EXTENSIONS = MOVIES | {"exr", "dpx", "tif", "tiff", "png", "jpg", "jpeg",
                             "webp", "bmp", "tga", "hdr", "gif"}


def asset_data(context, resolved, name):
    representation = context["representation"]
    if not resolved:
        raise FileNotFoundError("AYON could not resolve the representation path.")
    path = Path(resolved)
    ext = path.suffix[1:].lower()
    if ext not in MEDIA_EXTENSIONS:
        raise ValueError("Choose an image, image sequence or video.")
    files = representation.get("files") or []
    frames = [f for f in files if Path(f.get("name", "")).suffix.lower() == path.suffix.lower()]
    if not path.is_file() and ext not in MOVIES and len(frames) > 1:
        # Some AYON templates resolve to plate.####.exr.
        names = sorted(Path(f["name"]).name for f in frames)
        path = path.with_name(names[0])
    if not path.is_file():
        raise FileNotFoundError(f"AYON representation unavailable locally: {path}")
    return {"path": str(path), "sequence": ext not in MOVIES and len(frames) > 1,
            "representation": str(representation["id"]),
            "name": name or context["product"]["name"]}
