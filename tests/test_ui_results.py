"""frontend/public/results.json holds every number the UI's Landing, Trust and Technical screens show: it must
match the committed eval results, name its source files and carry no run date."""

import json
import re
from pathlib import Path

from scripts.export_ui_results import OUT, render

ROOT = Path(__file__).resolve().parent.parent


def test_committed_file_matches_the_sources():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), "stale: run `make ui-contract` and commit the file"


def test_every_group_names_source_files_that_exist():
    for name, group in json.loads(render()).items():
        assert group["sources"], name
        for source in group["sources"]:
            assert list(ROOT.glob(source)), (name, source)


def test_no_build_date_reaches_the_ui():
    assert not re.search(r"\d{4}-\d{2}-\d{2}|generated_at|run_at", render())
