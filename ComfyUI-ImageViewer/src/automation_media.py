"""Small display-referred media jobs for Automation. Use Comp for HDR finishing."""
from contextlib import closing
from pathlib import Path
import uuid

import numpy as np
from PIL import Image, ImageChops, ImageStat

from . import comp_io
from .matchmove_routes import Plate


def pixels(body, output, access):
    op, v = body["op"], body["values"]
    folder = Path(output) / "automation"
    if not access.within(str(folder / "check.png"), output):
        raise ValueError("Invalid automation folder")

    def limited(key, low, high):
        x = v.get(key)
        if type(x) is not int or not low <= x <= high:
            raise ValueError(f"{key} must be {low}–{high}")
        return x

    def open_plate(path):
        if not isinstance(path, str) or not path:
            raise ValueError("Expected media")
        probe = path
        if comp_io.is_sequence(path):
            frames = comp_io.sequence_numbers(path)
            if not frames:
                raise ValueError("Missing sequence")
            probe = comp_io.frame_path(path, frames[0])
        if not access.may_serve(probe):
            raise ValueError("Media is outside the available folders")
        return closing(Plate(path, access.may_serve))

    def picture(plate, frame):
        if not 0 <= frame < plate.frames:
            raise ValueError("Frame outside plate")
        image = plate.picture(frame)
        if image is None:
            raise ValueError("Cannot decode frame")
        return Image.fromarray((comp_io.still_pixels(image, "png") * 255 + .5).astype(np.uint8))

    def read(path):
        with open_plate(path) as p:
            return picture(p, 0)

    def save(image):
        folder.mkdir(exist_ok=True, parents=True)
        path = folder / (uuid.uuid4().hex + ".png")
        with path.open("xb") as f:
            image.save(f, "PNG")
        return str(path)

    if op == "sheet":
        files = body["files"]
        columns, size = limited("columns", 1, 32), limited("size", 32, 2048)
        if not isinstance(files, list) or not 1 <= len(files) <= 512:
            raise ValueError("Use 1–512 images")
        rows = (len(files)+columns-1)//columns
        if columns*rows*size*size > 32000000:
            raise ValueError("Use smaller contact sheet cells")
        canvas = Image.new("RGB", (columns*size, rows*size), "#18191b")
        for i, path in enumerate(files):
            im = read(path)
            im.thumbnail((size, size))
            canvas.paste(im, (i%columns*size+(size-im.width)//2, i//columns*size+(size-im.height)//2), im)
        return {"result": save(canvas)}

    if op in ("extract", "sample"):
        with open_plate(v["file"]) as p:
            if op == "extract":
                return {"result": save(picture(p, limited("frame", 0, p.frames-1)))}
            count = min(p.frames, limited("count", 1, 100))
            indices = np.linspace(0, p.frames-1, count).round().astype(int)
            return {"result": [save(picture(p, int(i))) for i in indices]}

    im = read(v["file"])
    if op == "proxy":
        side = limited("size", 32, 8192)
        im.thumbnail((side, side), Image.Resampling.LANCZOS)
    elif op == "difference":
        ref = read(v["reference"])
        if ref.size != im.size:
            raise ValueError("Compare images of equal size")
        delta = ImageChops.difference(im.convert("RGB"), ref.convert("RGB"))
        means = [x/255 for x in ImageStat.Stat(delta).mean]
        return {"result": sum(means)/3, "report": {"mean_absolute_rgb": means, "space": "sRGB"}}
    elif op == "mask":
        channel = v["channel"]
        mask = im.convert("L") if channel == "luma" else im.getchannel({"alpha":"A", "red":"R", "green":"G", "blue":"B"}[channel])
        if not 0 <= v["threshold"] <= 1:
            raise ValueError("Threshold must be between zero and one")
        mono = mask.point([255 if (x >= v["threshold"]*255) != v["invert"] else 0 for x in range(256)])
        im = Image.merge("RGBA", (mono,)*4)
    elif op in ("applyLayer", "inpaint"):
        mask = read(v["mask"]).convert("L")
        if im.size != mask.size:
            raise ValueError("Mask dimensions must match")
        if op == "inpaint":
            from .paint_math import heal
            im = Image.fromarray(heal(np.asarray(im), np.asarray(mask), limited("iterations", 1, 100)))
        else:
            layer = read(v["foreground"])
            if layer.size != im.size or not 0 <= v["opacity"] <= 1:
                raise ValueError("Use matching layer dimensions and opacity from zero to one")
            alpha = ImageChops.multiply(layer.getchannel("A"), mask)
            layer.putalpha(alpha.point(lambda x: x*v["opacity"]))
            im = Image.alpha_composite(im, layer)
    elif op == "outpaint":
        border = limited("padding", 1, 4096)
        size = im.width + 2*border, im.height + 2*border
        if size[0]*size[1] > 32000000:
            raise ValueError("Use a smaller canvas")
        canvas = Image.new("RGBA", size)
        canvas.paste(im, (border, border))
        mask = Image.new("RGBA", size, "white")
        mask.paste((0,0,0,0), (border,border,border+im.width,border+im.height))
        return {"result": save(canvas), "mask": save(mask)}
    else:
        raise ValueError("Unknown image operation")
    return {"result": save(im)}
