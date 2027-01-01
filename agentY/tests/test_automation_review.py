import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from src.utils import qa


class AutomationReview(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.files = [str(Path(tmp.name) / f"{i}.png") for i in range(8)]
        for p in self.files:
            Path(p).touch()
        cfg = patch.object(qa, "qa_settings", return_value={"enabled": True, "max_outputs": 3, "max_references": 2})
        cfg.start()
        self.addCleanup(cfg.stop)

    def test_overlapping_windows_cover_every_cut(self):
        with patch.object(qa, "check_set", return_value=qa.QaResult("set", True, checks=[{"result": "pass"}])) as check:
            r = qa.review_automation({"files": self.files, "brief": "Check lighting across cuts"})
        self.assertEqual(r["state"], "passed")
        self.assertEqual([call.args[0] for call in check.call_args_list],
                         [self.files[i:i+3] for i in (0, 2, 4, 6)])

    def test_no_false_pass(self):
        for result in (qa.QaResult("item", True, error="missing model"),
                       qa.QaResult("item", True, checks=[{"result": "n/a"}]),
                       qa.QaResult("item", True, secondhand=True)):
            with patch.object(qa, "check_output", return_value=result):
                r = qa.review_automation({"files": self.files[:1], "brief": "lighting"})
                self.assertEqual(r["state"], "unavailable")

    def test_failure_is_retained(self):
        with patch.object(qa, "check_output", return_value=qa.QaResult("item", False, "wrong grade")):
            r = qa.review_automation({"files": self.files[:1], "brief": "grade"})
            self.assertEqual(r["state"], "failed")
            self.assertEqual(r["summary"], "wrong grade")
