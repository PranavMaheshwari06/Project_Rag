"""The citation check: which sentences are drawn, and that an unfinished sheet gives no number."""

import pytest

from scripts.citation_support import cited_sentences, count, draw

ROW = {"qid": "a", "question": "GRE?", "refused": False,
       "text": "Yes, e.g. a GRE is needed [1][3]. Apply early.\n\nMinimum:\n- **Quantitative:** 164 [3]",
       "citations": [{"marker": 1, "chunk_id": "c1", "url": "https://x.example"},
                     {"marker": 3, "chunk_id": "c3", "url": "https://x.example"}]}
PASSAGES = {"c1": "GRE required.", "c3": "Quantitative 164."}


def test_only_sentences_with_a_marker_are_drawn_with_every_passage_they_cite():
    assert cited_sentences(ROW) == [("Yes, e.g. a GRE is needed [1][3].", [1, 3]), ("Quantitative: 164 [3]", [3])]
    sheet = draw([ROW, {**ROW, "refused": True}], PASSAGES, 100, 0)
    assert len(sheet) == 2 and {r["supported"] for r in sheet} == {""}
    both = next(r for r in sheet if r["sentence"].startswith("Yes"))
    assert both["passage"] == "[1] GRE required.\n\n[3] Quantitative 164." and both["url"] == "https://x.example"


def test_the_draw_is_repeatable_and_a_missing_passage_stops_it():
    many = [{**ROW, "question": str(i)} for i in range(30)]
    assert draw(many, PASSAGES, 10, 0) == draw(many, PASSAGES, 10, 0) != draw(many, PASSAGES, 10, 1)
    with pytest.raises(KeyError):
        draw([ROW], {"c1": "GRE required."}, 10, 0)


def test_partly_is_not_support_and_an_unmarked_row_stops_the_count():
    rows = [{"id": i, "supported": m} for i, m in enumerate(["yes", "Yes ", "partly", "no"])]
    out = count(rows)
    assert (out["yes"], out["partly"], out["no"], out["supported_rate"]) == (2, 1, 1, 0.5)
    with pytest.raises(SystemExit):
        count([*rows, {"id": 9, "supported": ""}])
