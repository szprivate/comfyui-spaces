import shutil
from pathlib import Path

import pyblish.api
from ayon_core.pipeline.publish import Extractor


class ExtractSpacesOutput(Extractor):
    label = "Stage Spaces output"
    hosts = ["spaces"]
    families = ["render", "workfile"]
    order = pyblish.api.ExtractorOrder

    def process(self, instance):
        if "spacesFiles" not in instance.data:
            return
        paths = [Path(p) for p in instance.data["spacesFiles"]]
        staging = Path(self.staging_dir(instance))
        for path in paths:
            shutil.copy2(path, staging / path.name)
        ext = paths[0].suffix[1:].lower()
        names = [p.name for p in paths]
        instance.data.setdefault("representations", []).append({
            "name": ext, "ext": ext, "stagingDir": str(staging),
            "files": names[0] if len(names) == 1 else names,
        })
