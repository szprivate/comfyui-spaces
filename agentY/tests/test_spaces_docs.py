"""Regression cases for product help in the panel. No model or network required."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.utils import spaces_docs as docs


class Manual(unittest.TestCase):
    def test_feature_questions_retrieve_the_actual_instructions(self):
        cases = [
            ("How do I get started with Spaces?", "field-guide.md", "Load Image"),
            ("How do I open the Graph panel?", "field-guide.md", "left strip"),
            ("How do I train a LoRA?", "dataset.md", "Approve & train"),
            ("Where do I set the context?", "field-guide.md", "top bar"),
            ("What is the difference between Comp and Paint?", "field-guide.md", "Merge"),
            ("What is Spaces?", "index.md", "AI production studio"),
            ("How do I uninstall a ComfyUI build?", "install.md", "Trash"),
            ("How do I move the graph to my second monitor?", "workspace.md", "Move to new window"),
            ("How do I change a keyboard shortcut?", "hotkeys.md", "Record"),
            ("How do I select a range in History?", "history.md", "Shift"),
            ("What is Spaces Save?", "nodes.md", "writes the result to disk"),
            ("How do I load a video as frames?", "tools.md", "IMAGE"),
            ("How do I track a camera?", "matchmove.md", "eight tracks"),
            ("How do I send an animated scene to Blender?", "3d-reference.md", "Blender"),
            ("How do I use the 3D path tracer?", "3d.md", "Path traced"),
            ("Where can I find the source scene for a playblast?", "dependencies.md", "Show dependencies"),
            ("How can I split a clip in Edit?", "edit-reference.md", "blade"),
            ("How do I animate a title in Motion?", "motion.md", "stopwatch"),
            ("How do I use Clone Stamp?", "paint.md", "Alt"),
            ("Where do I set the OCIO config?", "comp-reference.md", "OCIO"),
            ("How do I publish a render to AYON?", "ayon.md", "Publish"),
            ("How do I use an OpenAI compatible endpoint?", "using-agentY.md", "base URL"),
        ]
        for question, page, words in cases:
            with self.subTest(question=question):
                results = docs.search(question, limit=3)
                self.assertTrue(any(hit.page.endswith(page) and words.lower() in hit.text.lower()
                                    for hit in results), [h.heading for h in results])
                context = docs.turn_context(question)
                self.assertIn("https://github.com/szprivate/comfyui-spaces/blob/main/docs/", context)
                self.assertLess(len(context), 4300)
                self.assertNotIn("\n\n", context.strip())

    def test_skip_generation_and_irrelevant_messages(self):
        for text in ("", "continue", "Can you generate an image of a red car?",
                     "Make a video of a person in the rain?", "What is the capital of Italy?",
                     "How does snorfblort work?", "How do I save? " * 200):
            self.assertEqual(docs.turn_context(text), "", text)

    def test_only_published_guides_and_refresh_after_update(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            self.assertEqual(docs.search("needle", root=root), [])
            folder = root / "docs"
            folder.mkdir()
            (root / "mkdocs.yml").write_text("nav:\n  - Guide: guide.md\n  - Broken: gone.md\n"
                                             "  - Escape: ../outside.md\n  - Link: link.md\n"
                                             "  - Plan: spaces/pages/worlds/PLAN.md\n")
            outside = root / "outside.md"
            outside.write_text("needle private")
            (folder / "private.md").write_text("needle private")
            try:
                (folder / "link.md").symlink_to(outside)
            except OSError:
                pass  # Some Windows accounts cannot create symbolic links.
            guide = folder / "guide.md"
            guide.write_text("# Manual\n## The switch\nNeedle old\n## The switch\nNeedle again")
            hits = docs.search("needle", root=root)
            self.assertEqual([p.text for p in hits], ["Needle old", "Needle again"])
            self.assertIn("guide.md#the-switch-1", hits[1].cite())
            guide.write_text("# Manual\nNeedle changed and reloaded")
            self.assertEqual(docs.search("needle", root=root)[0].text, "Needle changed and reloaded")
            guide.unlink()
            self.assertEqual(docs.search("needle", root=root), [])

    def test_turn_grounding_and_cleanup_without_memory(self):
        from test_viewer_state_context import stub, turn, count
        p = stub()
        question = "How do I track a camera?"
        prompt = turn(p, question)
        self.assertIn("eight tracks", prompt)
        self.assertTrue(prompt.endswith(question))
        self.assertEqual(count(p, "[SPACES MANUAL"), 1)
        turn(p, "make it blue")
        self.assertEqual(count(p, "[SPACES MANUAL"), 0)
        self.assertEqual(count(p, question), 1)
        with mock.patch.object(docs, "search", side_effect=OSError("unreadable guide")):
            self.assertTrue(turn(p, question).endswith(question))

    def test_registered_tools_and_direct_panel_search(self):
        from src.tools import ORCHESTRATOR_TOOLS, INFO_TOOLS, search_spaces_docs
        from src.utils.agentY_server import _handle_command, SLASH_COMMANDS
        for tools in (ORCHESTRATOR_TOOLS, INFO_TOOLS):
            self.assertIn(search_spaces_docs, tools)
        self.assertIn("/docs", [c["name"] for c in SLASH_COMMANDS])
        hit = _handle_command("test", "/docs camera tracking")[0]
        self.assertEqual(hit["type"], "system")
        self.assertEqual(hit["data"], search_spaces_docs("camera tracking"))
        self.assertIn("matchmove.md#track-a-moving-camera", hit["data"])
        self.assertIn("docs/index.md", _handle_command("test", "/help")[0]["data"])
        self.assertIn("No matching", search_spaces_docs("snorfblort"))

    def test_docs_slash_command_streams_sources_without_running_a_model(self):
        from route_client import authorised_client
        from src.utils import agentY_server as server
        client = authorised_client()
        with mock.patch.object(server, "cs") as store, mock.patch.object(server, "_run_pipeline_stream") as llm:
            store.get_thread.return_value = {"id": "test"}
            result = client.post("/agentY/chat", json={"message": "/docs camera tracking", "thread_id": "test"})
            self.assertEqual(result.status_code, 200)
            body = result.get_data(as_text=True)
            self.assertIn("matchmove.md#track-a-moving-camera", body)
            self.assertIn("eight tracks", body)
            self.assertIn("done", body)
            llm.assert_not_called()
