"""Build the uploadable AYON server addon, including private/client.zip."""
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import package

ROOT = Path(__file__).resolve().parent


def add(archive, name, data):
    # Stable archive metadata, independent of workstation paths and mtimes.
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    if isinstance(data, Path):
        data = data.read_text(encoding="utf-8")
    archive.writestr(info, data, compress_type=ZIP_DEFLATED)


def build(output):
    output.mkdir(parents=True, exist_ok=True)
    target = output / f"{package.name}-{package.version}.zip"
    client = BytesIO()
    with ZipFile(client, "w") as archive:
        for path in sorted((ROOT / "client" / package.client_dir).rglob("*.py")):
            add(archive, path.relative_to(ROOT / "client").as_posix(), path)
        add(archive, f"{package.client_dir}/version.py", f'__version__ = "{package.version}"\n')
        add(archive, f"{package.client_dir}/LICENSE", ROOT.parent / "LICENSE")
    with ZipFile(target, "w") as archive:
        add(archive, "package.py", ROOT / "package.py")
        add(archive, "server/__init__.py", ROOT / "server/__init__.py")
        add(archive, "LICENSE", ROOT.parent / "LICENSE")
        add(archive, "private/client.zip", client.getvalue())
    return target


if __name__ == "__main__":
    print(build(ROOT / "package"))
