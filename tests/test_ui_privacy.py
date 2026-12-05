"""frontend/src/generated/privacy.md is the UI's copy of the privacy notice; docs/privacy-notice.md is the source."""

from pathlib import Path

from scripts.export_ui_privacy import OUT, render

ROOT = Path(__file__).resolve().parent.parent


def test_committed_copy_matches_the_notice():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), "stale: run `make ui-contract` and commit the file"
    assert render() == (ROOT / "docs/privacy-notice.md").read_text(encoding="utf-8")
