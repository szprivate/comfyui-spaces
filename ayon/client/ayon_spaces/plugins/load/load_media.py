from ayon_core.pipeline import LoaderPlugin, registered_host
from ayon_spaces.media import MEDIA_EXTENSIONS, asset_data


class LoadSpacesMedia(LoaderPlugin):
    label = "Load into Spaces"
    product_base_types = {"*"}
    representations = {"*"}
    extensions = MEDIA_EXTENSIONS

    def load(self, context, name=None, namespace=None, options=None):
        payload = asset_data(context, self.filepath_from_context(context), name)
        return registered_host().session.call("load", payload)
