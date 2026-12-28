"""HTML parsing: main content preferred, tables and definition lists kept
as label/value text. PDF parsing is checked through the real ingest report."""

from ingestion.crawler import RawDoc
from ingestion.parser import parse

HTML = """<html><head><title>MSc Informatics</title></head><body>
<div class="menu"><p>Menu noise</p></div>
<main>
  <h1>MSc Informatics</h1>
  <p>Admission requirements:</p>
  <table><tr><th>Requirement</th><th>Minimum</th></tr>
         <tr><td>IELTS</td><td>6.5</td></tr></table>
  <dl><dt>Deadline</dt><dd>31 May</dd></dl>
  <form><p>Newsletter</p></form>
</main></body></html>"""


def _parse(html):
    return parse(RawDoc(source="s", doc_id="d", title_hint="t", url="https://x", kind="html", content=html))


STRAY_END_TAG = (
    '<html><head><title>Language</title></head><body><div class="wrap"><nav>menu</nav><main><h1>Language</h1><p>Intro</p></div>'
    '<div class="accordion"><h4>English</h4><ul><li>IELTS Academic 6.5</li></ul></div></main><footer>foot</footer></div></body></html>'
)


def test_stray_end_tag_does_not_cut_main_short():
    doc = _parse(STRAY_END_TAG)
    assert doc.title == "Language"
    assert "IELTS Academic 6.5" in doc.text and "#### English" in doc.text
    assert "menu" not in doc.text and "foot" not in doc.text


def test_main_preferred_and_tables_kept():
    doc = _parse(HTML)
    assert doc.title == "MSc Informatics"
    assert "Menu noise" not in doc.text and "Newsletter" not in doc.text
    assert "| Requirement | Minimum |" in doc.text
    assert "| IELTS | 6.5 |" in doc.text
    assert "- Deadline: 31 May" in doc.text


def test_body_fallback_without_main():
    doc = _parse("<html><body><h2>Visa</h2><p>Blocked account required.</p></body></html>")
    assert "## Visa" in doc.text and "Blocked account required." in doc.text


def test_accordion_scope_headings_precede_their_content():
    doc = _parse('''<main><h2>Deadlines</h2>
      <div><a class="accordion-title">German degree</a><dl><dt>Deadline</dt><dd>15 July</dd></dl></div>
      <div><a class="accordion-title">Foreign degree</a><p>31 May</p></div>
      <details><summary>Exemptions</summary><p>Only with proof</p></details>
      <div role="button" aria-expanded="false" aria-controls="profile">Profile tab</div><p>Profile contents</p></main>''')
    assert doc.text.index("#### German degree") < doc.text.index("15 July")
    assert doc.text.index("#### Foreign degree") < doc.text.index("31 May")
    assert doc.text.count("#### Exemptions") == 1
    assert "#### Profile tab" not in doc.text


def test_text_placed_straight_in_a_box_is_kept_in_order():
    doc = _parse('''<main><h2>Profile</h2><p>Language: English</p><div class="grid">
      <div><span>Application deadline:</span></div>
      <div><span>Non-EU nationals</span><br><strong>First semester:</strong> July 15 for winter term<br></div></div>
      <h3>Next</h3></main>''')
    assert "Non-EU nationals First semester: July 15 for winter term" in doc.text
    order = ["Language: English", "Application deadline:", "Non-EU nationals", "### Next"]
    assert [doc.text.index(s) for s in order] == sorted(doc.text.index(s) for s in order)


def test_loose_text_beside_a_paragraph_is_kept_once():
    doc = _parse('<main><div>Fees are due. <a href="/x">See the list</a><p>Pay by May.</p>Late fees apply.</div></main>')
    assert doc.text == "Fees are due. See the list\n\nPay by May.\n\nLate fees apply."


def test_a_box_of_links_or_buttons_is_a_menu_and_stays_out():
    doc = _parse('<main><div><a href="/a">Search results</a> | <a href="/b">Contact</a></div>'
                 '<div><button>Apply now</button></div><!-- note --><p>Content</p></main>')
    assert doc.text == "Content"


def test_boxes_inside_tables_and_lists_are_not_repeated():
    doc = _parse("<main><table><tr><td><div>IELTS</div></td><td>6.5</td></tr></table><ul><li><div>Passport</div></li></ul></main>")
    assert doc.text.count("IELTS") == 1 and doc.text.count("Passport") == 1


def test_photo_credits_and_repeated_widget_labels_in_boxes_stay_out():
    row = "<h3>Step {}</h3><div>Permalink:</div><p>Text {}.</p>"
    text = _parse("<main><div>© Jane Doe</div><div>Copyright: © Jane Doe</div><div>Limited capacity:</div><div>no</div>"
                  + "".join(row.format(i, i) for i in range(3)) + "<div>Other:</div><div>no</div></main>").text
    assert "Jane Doe" not in text and "Permalink" not in text
    assert text.count("no") == 2 and "Limited capacity:" in text  # a value may repeat once
