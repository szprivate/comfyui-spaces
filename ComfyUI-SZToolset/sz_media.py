"""Local media path decoding for SZImageLoad. PyAV ships with ComfyUI."""
import json
import os

import numpy as np
import torch
import psutil

VIDEO_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi", ".gif",
                    ".mpeg", ".mpg", ".wmv", ".ogv", ".flv", ".mxf", ".mts", ".m2ts"}


def is_video(path):
    return os.path.splitext(path)[1].lower() in VIDEO_EXTENSIONS


def dimensions(w, h, width, height):
    if not width and not height:
        return w, h
    return width or max(1, round(w * height / h)), height or max(1, round(h * width / w))


def video_info(w, h, count, rate, size, loaded, fps, duration=None):
    return dict(source_width=w, source_height=h, source_frame_count=count,
                source_fps=rate, source_duration=duration or count / rate,
                loaded_width=size[0], loaded_height=size[1], loaded_frame_count=loaded,
                loaded_fps=fps, loaded_duration=loaded / fps)


def metadata_text(path, info, details, sequence=False):
    """Readable JSON for STRING consumers. Stills have no intrinsic timing."""
    kind = "video" if is_video(path) else "sequence" if sequence else "image"
    result = {"file": os.path.basename(path), "kind": kind}
    for prefix in ("source", "loaded"):
        fields = ("width", "height") if kind == "image" else (
            "width", "height", "fps", "frame_count", "duration")
        result[prefix] = {key: info.get(f"{prefix}_{key}") for key in fields}
    result.update(details)
    return json.dumps(result, indent=2, ensure_ascii=False, default=str)


def video_metadata(media):
    stream = media.streams.video[0]
    details = {"container": media.format.name, "codec": stream.codec_context.name,
               "pixel_format": stream.codec_context.pix_fmt,
               "tags": dict(media.metadata), "video_tags": dict(stream.metadata)}
    if media.streams.audio:
        track = media.streams.audio[0]
        codec = track.codec_context
        details["audio"] = {"codec": codec.name, "sample_rate": codec.sample_rate,
                            "channels": codec.channels, "tags": dict(track.metadata)}
    return details


def _audio(path, start, duration):
    import av
    with av.open(path, options={"protocol_whitelist": "file"}) as media:
        if not media.streams.audio:
            return None
        stream = media.streams.audio[0]
        rate = stream.codec_context.sample_rate
        convert = av.AudioResampler(format="fltp", layout=stream.codec_context.layout, rate=rate)
        chunks = []
        first, end = round(start * rate), round((start + duration) * rate)
        cursor = 0
        for frame in media.decode(stream):
            for block in convert.resample(frame):
                stop = cursor + block.samples
                if stop > first and cursor < end:
                    chunks.append(block.to_ndarray()[:, max(0, first - cursor):end - cursor])
                cursor = stop
            if cursor >= end:
                break
        if chunks:
            return {"waveform": torch.from_numpy(np.concatenate(chunks, axis=1))[None],
                    "sample_rate": rate}


def read_video(path, *, force_rate=0, custom_width=0, custom_height=0,
               frame_load_cap=0, skip_first_frames=0, select_every_nth=1, preview=0, metadata=None):
    import av
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    with av.open(path, options={"protocol_whitelist": "file"}) as media:
        if not media.streams.video:
            raise ValueError("No video stream in " + path)
        stream = media.streams.video[0]
        if metadata is not None:
            metadata.update(video_metadata(media))
        w, h = stream.codec_context.width, stream.codec_context.height
        rate = float(stream.average_rate or stream.guessed_rate or 24)
        duration = float(stream.duration * stream.time_base) if stream.duration else (media.duration or 0) / av.time_base
        count = stream.frames or round(duration * rate)
        size = dimensions(w, h, custom_width, custom_height)
        if preview and max(size) > preview:
            size = tuple(max(1, round(d * preview / max(size))) for d in size)
        sample_rate = force_rate or rate
        fps = sample_rate / select_every_nth
        # Work in output ticks to avoid cumulative rounding errors. One source
        # frame may cover several ticks when increasing the playback rate.
        tick = skip_first_frames
        # Leave space for the uint8 staging buffers and float32 output.
        budget = psutil.virtual_memory().available
        frames = []
        decoded = 0
        for decoded, frame in enumerate(media.decode(stream), 1):
            pixels = None
            while tick * rate < decoded * sample_rate:
                if not preview and (len(frames) + 1) * size[0] * size[1] * 24 > budget:
                    raise RuntimeError("Not enough RAM to load this video. Reduce frame_load_cap or the dimensions.")
                if pixels is None:
                    pixels = frame.reformat(width=size[0], height=size[1], format="rgba").to_ndarray()
                frames.append(pixels)
                tick += select_every_nth
                if frame_load_cap and len(frames) >= frame_load_cap:
                    break
            if frame_load_cap and len(frames) >= frame_load_cap:
                break
        if not frames:
            raise ValueError("No frames to load. Check the path and skip_first_frames.")
    info = video_info(w, h, count or decoded, rate, size, len(frames), fps, duration)
    if preview:
        from PIL import Image
        return [Image.fromarray(f) for f in frames], info
    pixels = np.stack(frames)
    frames.clear()
    rgba = torch.from_numpy(pixels).float().div_(255)
    del pixels
    audio = _audio(path, skip_first_frames / sample_rate, info["loaded_duration"])
    return rgba[..., :3], rgba[..., 3], audio, info
