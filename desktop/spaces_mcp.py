"""Start the bundled stdio server from any client working directory."""
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit


def local_address(profile):
    try:
        address = json.loads(profile.read_text(encoding="utf-8"))["address"]
        url = urlsplit(address)
        if (url.scheme in ("http", "https") and url.hostname in ("localhost", "127.0.0.1")
                and not (url.username or url.password or url.query or url.fragment)):
            return address.rstrip("/")
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass
    return None


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "agentY-mcp"
    os.chdir(root)
    sys.path.insert(0, str(root))
    address = local_address(Path(sys.argv[1]))
    if address:
        os.environ.setdefault("COMFYUI_URL", address)

    from src.mcp_server import main
    if "--check" not in sys.argv[2:]:
        main()
