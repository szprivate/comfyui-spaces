"""Named media sockets for authoring an Automation workflow in ComfyUI.

The Automation runner replaces each marker with the corresponding native
loader in its per-item API prompt. The editable workflow keeps the markers.
"""


class AutomationInput:
    CATEGORY = "Spaces/Automation"
    FUNCTION = "unbound"
    DESCRIPTION = ("Name this input, connect it to your workflow and choose Apply workflow "
                   "in Spaces. Supply its media on the Automation node and run from there.")

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"name": ("STRING", {"default": cls.LABEL})}}

    def unbound(self, name):
        raise ValueError(f"Supply '{name}' on the ComfyUI Workflow node and run from Spaces Automation.")


class ImageInput(AutomationInput):
    LABEL = "Image"
    RETURN_TYPES = ("IMAGE", "MASK")


class VideoInput(AutomationInput):
    LABEL = "Video"
    RETURN_TYPES = ("VIDEO",)


class AudioInput(AutomationInput):
    LABEL = "Audio"
    RETURN_TYPES = ("AUDIO",)


class MaskInput(AutomationInput):
    LABEL = "Mask"
    RETURN_TYPES = ("MASK",)
    DESCRIPTION = AutomationInput.DESCRIPTION + " Reads the red channel of a grayscale matte."


INPUT_NODES = {"SpacesAutomation" + cls.LABEL: cls for cls in (ImageInput, VideoInput, AudioInput, MaskInput)}
