"""Fixed replies that need no retrieval and no model (PR B, C2-C4): greeting, thanks or goodbye, a short
programme question with no programme named (clarify), and a chance or eligibility question (redirect to the
eligibility check: the chat never decides eligibility). Plus the wording of a gate refusal with no admissions
word (off topic). Each rule matches whole messages narrowly: a miss costs a normal answer, a false hit hides one."""

import re

from retrieval.filters import UNIVERSITIES

EXAMPLES = ('For example: "What IELTS score does TUM Informatics need?", "When is the RWTH Data Science '
            'deadline?" or "How much money goes into the blocked account?"')
REPLIES = {
    "greeting": ("Hi! I answer questions about admission to English-taught Computer Science, Data Science and AI "
                 "master's programmes at eight German universities, citing the official pages. " + EXAMPLES),
    "thanks": "You're welcome. Ask another question whenever you like.",
    "clarify": ("Which programme do you mean? This differs by university and programme, so name one, for example "
                "TUM Informatics or RWTH Data Science, and I'll look it up in its official pages."),
    "redirect": ("I can't predict admission, and this chat never decides eligibility. Use the "
                 "eligibility check: it compares your degree, grades and test scores with the programme's official "
                 "requirements one by one, with margins and sources. You can ask me about any single requirement "
                 "here."),
}
OFF_TOPIC = ("I can only help with admission to English-taught Computer Science, Data Science and AI master's "
             "programmes in Germany. " + EXAMPLES)

# a message made only of these words is small talk; the second set makes it thanks or goodbye
GREETING_WORDS = set("hi hello hey hiya there good morning afternoon evening how are you doing who what can do a "
                     "bot u help me is this".split())
THANKS_WORDS = set("thanks thank thx so much that helped ok okay bye goodbye cool got it nice lol great perfect "
                   "cheers alright see ya".split())
# topics that differ by programme, so a bare one needs the programme first. APS, visa and money are country rules
TOPIC = re.compile(r"\b(fees?|tuition|deadlines?|gre|gmat|ielts|toefl|requirements?|documents?|c?gpa|lor|sop|"
                   r"language|portal|seats|ects|credits|interview|intake)\b")
PROGRAMME = re.compile(r"informati|computer science|\bcs\b|data (science|engineering)|\bai\b|artificial|\bdea\b|"
                       r"\bdsai\b|\bcds\b|machine learning")
CLARIFY_MAX_WORDS = 3
REDIRECT = re.compile(
    r"\b(will|can|could) i (get|be) (in|into|admitted|accepted|selected)\b|\b(my|of) (chances?|probability)\b"
    r"|\bchances? (of|for|at)\b|\bprobability of\b|\bam i (eligible|qualified|a good fit)\b|\bdo i qualify\b"
    r"|\bmy profile (good|strong)|\brate my profile\b|\bwhich\b.{0,40}\bcan i get into\b"
    r"|\bwill \w+(?: \w+){0,3} (admit|accept) me\b")
# any of these makes a refused question an admissions one: it keeps the plain refusal, not the off-topic reply
STUDY = re.compile(r"\b(admi\w*|appl\w*|master\w*|msc|ms|programm?e?s?|degree|universit\w*|uni|stud\w*|enrol\w*|"
                   r"semester|visa|aps|blocked|insurance|transcripts?|bachelor\w*|course\w*|german\w*|germany)\b"
                   rf"|{TOPIC.pattern}")


def _words(query: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", query.lower().replace("’", "'"))


def conversation_reply(query: str) -> tuple[str, str] | None:
    """(kind, text) when the message gets a fixed reply, else None (retrieval and the model answer it)."""
    words, text = _words(query), query.lower()
    if words and set(words) <= GREETING_WORDS | THANKS_WORDS:
        kind = "thanks" if set(words) & THANKS_WORDS - GREETING_WORDS else "greeting"
        return kind, REPLIES[kind]
    if REDIRECT.search(text):
        return "redirect", REPLIES["redirect"]
    named = PROGRAMME.search(text) or any(re.search(p, text) for p in UNIVERSITIES.values())
    if len(words) <= CLARIFY_MAX_WORDS and TOPIC.search(text) and not named:
        return "clarify", REPLIES["clarify"]
    return None


def off_topic(query: str) -> bool:
    return not STUDY.search(query.lower())
