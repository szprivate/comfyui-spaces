from ayon_core.pipeline import registered_host
from ayon_core.pipeline.create import AutoCreator


class SpacesOutput(AutoCreator):
    skip_discovery = True
    host_name = "spaces"

    def collect_instances(self):
        # The selection belongs to this Publisher window, never a saved graph.
        pass

    def update_instances(self, update_list):
        pass

    def create(self):
        item = registered_host().publish_item
        if not item or item["kind"] != self.product_base_type:
            return
        ctx = self.create_context
        folder = ctx.get_current_folder_entity()
        task = ctx.get_current_task_entity()
        variant = "Main"
        product = self.get_product_name(ctx.get_current_project_name(), folder, task, variant)
        self._create_instance(product, {
            "folderPath": folder["path"], "task": task["name"], "variant": variant,
            "spacesFiles": item["files"], "label": product,
        })


class SpacesRender(SpacesOutput):
    skip_discovery = False
    identifier = "spaces.render"
    product_base_type = "render"
    label = "Spaces render"


class SpacesWorkfile(SpacesOutput):
    skip_discovery = False
    identifier = "spaces.workfile"
    product_base_type = "workfile"
    label = "Spaces workflow"
