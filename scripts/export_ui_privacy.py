"""Write frontend/src/generated/privacy.md: a copy of docs/privacy-notice.md, which the /privacy screen renders. The
frontend's Docker build context is frontend/ only, so it cannot import from docs/. tests/test_ui_privacy.py fails
when stale.

Usage: export_ui_privacy.py (or `make ui-contract`)."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = "frontend/src/generated/privacy.md"
NOTICE = "docs/privacy-notice.md"


def render() -> str:
    return (ROOT / NOTICE).read_text(encoding="utf-8")


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
