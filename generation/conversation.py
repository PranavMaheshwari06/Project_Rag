"""Fixed replies that need no retrieval and no model (PR B, C2-C4): greeting, thanks or goodbye, a short
programme question with no programme named (clarify), and a chance or eligibility question (redirect to the
eligibility check: the chat never decides eligibility). Plus the wording of a gate refusal with no admissions
word (off topic). Each rule matches whole messages narrowly: a miss costs a normal answer, a false hit hides one."""

import re
from typing import Literal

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
OFF_TOPIC = ("Sorry, that one is outside my lecture hall. I can only help with admission to English-taught Computer "
             "Science, Data Science and AI master's programmes in Germany. " + EXAMPLES)
# the gate refused a question that does sound like admissions
NOT_IN_PAGES = ("Sorry, I searched my official pages and came back empty-handed. I'd rather send you to the source "
                "than guess: please check the university's own page or its international office. If you left "
                "out the university or programme, name it and ask me again.")

# a message made only of these words is small talk; the second set makes it thanks or goodbye
GREETING_WORDS = set("hi hello hey hiya there good morning afternoon evening how are you doing who what can do a "
                     "bot u help me is this".split())
THANKS_WORDS = set("thanks thank thx so much that helped ok okay bye goodbye cool got it nice lol great perfect "
                   "cheers alright see ya".split())
# a programme outside computer science, data science and AI, asked about as the target. The student's own subject
# ("my bachelor is in mechanical engineering") is not one
OTHER_FIELD = (r"(?:(?:mechanical|civil|electrical|chemical|industrial|automotive|aerospace|biomedical) engineering|"
               r"medicine|law|business administration|finance|economics|psychology|architecture|biology|chemistry|"
               r"physics|marketing|nursing|pharmacy)")
OTHER_PROGRAMME = re.compile(rf"\b(?:mba|{OTHER_FIELD} (?:master'?s?|msc|program(?:me)?)|"
                             rf"(?:master'?s?|msc|program(?:me)?) (?:in|of) {OTHER_FIELD})\b")
OWN_SUBJECT = re.compile(r"\b(?:bachelor\w*|b\.?sc|b\.?tech|b\.?e|degree|background|graduates?|graduated|studied|done|did|"
                         r"already|i (?:have|hold|finished|completed))\b")
# topics that differ by programme, so a bare one needs the programme first. APS, visa and money are country rules
TOPIC = re.compile(r"\b(fees?|tuition|deadlines?|gre|gmat|ielts|toefl|requirements?|documents?|c?gpa|lor|sop|"
                   r"language|portal|seats|ects|credits|interview|intake)\b")
PROGRAMME = re.compile(r"informati|computer science|\bcs\b|data (science|engineering)|\bai\b|artificial|\bdea\b|"
                       r"\bdsai\b|\bcds\b|machine learning")
CLARIFY_MAX_WORDS = 3
# words that make "requirement" one requirement, which the pages answer, instead of the whole decision
SINGLE = (r"\b(?:english|language|ielts|toefl|gre|gate|c?gpa|grade|credits?|ects|german|blocked|visa|aps|insurance|permit|"
          r"deadline|financial|funds)\b")
REDIRECT = re.compile(
    r"\b(will|can|could) i (get|be) (in|into|admitted|accepted|selected)\b|\b(my|of) (chances?|probability)\b"
    r"|\bchances? (of|for|at)\b|\bprobability of\b|\bam i (eligible|qualified|a good fit)\b|\bdo i qualify\b"
    r"|\bmy profile (good|strong)|\brate my profile\b|\bwhich\b.{0,40}\bcan i get into\b"
    r"|\bwill \w+(?: \w+){0,3} (admit|accept) me\b|\bam i still (eligible|qualified)\b"
    r"|\bmy (profile|background|cgpa|gpa|grades?|degree)\b.{0,20}\b(good|strong) enough\b"
    # all requirements at once; a question about one of them ("the English requirement") is answered from the pages
    rf"|\b(do|does|would|will) (?!.{{0,60}}{SINGLE})(i|my \w+) (meet|fulfil+|satisfy)\b.{{0,60}}\b(requirements?|criteria)\b")

# a reply that decides for the student: "you do not meet the requirements", "you qualify". One requirement ("you meet
# the English requirement") is a fact, and so is being eligible for something other than admission (a scholarship).
# Wordings, not meaning: an unusual verdict can still pass, so the prompt forbids it too
_ADVERBS = r"(?: (?:do|would|will|be|not|currently|already|fully|also|therefore|still|likely|yet|clearly|considered))*"
VERDICT = re.compile(
    rf"\b(?:you|your (?:profile|background|qualifications|application|\w+ and \w+))"
    rf"(?: (?:don't|doesn't|does not|wouldn't|won't|cannot|can't))?{_ADVERBS} (?:"
    rf"(?:meets?|fulfil+s?|satisf(?:y|ies)) (?:(?!{SINGLE})[\w.'-]+ ){{0,7}}?(?:requirements|criteria|every requirement)\b(?! (?:for|of|on) .{{0,40}}{SINGLE})"
    r"|(?:qualify|qualifies)\b(?P<q>.{0,80}))"
    rf"|\byou(?: are|'re| aren't| will| won't| would| wouldn't){_ADVERBS} (?:eligible|qualified|admitted|accepted|ineligible)\b"
    r"(?P<e>.{0,80})", re.I)
NEGATIVE = re.compile(r"\bnot\b|n't\b|\bcannot\b|\bineligible\b", re.I)
BENEFIT = re.compile(r"\b(insurance|rates?|scholarships?|stipends?|grants?|funding|permits?|visas?|work|extension|exam|"
                     r"stage|exemption|tariffs?|housing|accommodation)\b", re.I)
# the condition or purpose around it makes it a rule about anyone: "if you do not meet ...", "you are eligible if ..."
CONDITION_BEFORE = re.compile(r"(?<!\beven )\bif\b|\b(whether|unless|until|ensure|checks?|provided|once|as soon as|so that|"
                              r"(proof|prove|show) that)\b|\b(if|when|before|after)\W*$", re.I)
CONDITION_AFTER = re.compile(r"\W*(?:[\w'-]+\W+){0,6}?(?<!\beven )(if|once|provided|unless|as long as|when you)\b", re.I)


def _about_admission(rest: str) -> bool:
    """What follows "eligible" or "qualify": nothing in particular, or a programme, but not some other benefit."""
    target = re.match(r" (?:for|to) (.*)", rest)
    if target is None:
        return True
    said = re.split(r"[.,;:]\s|\[", target[1].lower())[0]
    return not BENEFIT.search(said) and bool(
        PROGRAMME.search(said) or re.search(r"\b(admi\w+|appl\w+|program\w*|master\w*|m\.?sc|degree|this|it)\b", said)
        or named_universities(said))


def named_universities(text: str) -> set[str]:
    return {name for name, pattern in UNIVERSITIES.items() if re.search(pattern, text.lower())}


def states_verdict(text: str) -> Literal["yes", "no"] | None:
    """The overall eligibility verdict a reply gives the student, if it gives one."""
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", text.replace("’", "'").replace("*", "")):
        for m in VERDICT.finditer(sentence):
            rest = m["q"] or m["e"] or ""
            after = rest if m["q"] is not None or m["e"] is not None else sentence[m.end():]
            if (_about_admission(rest) and not CONDITION_BEFORE.search(sentence[:m.start()])
                    and not CONDITION_AFTER.match(after)):
                return "no" if NEGATIVE.search(m[0].removesuffix(rest) if rest else m[0]) else "yes"
    return None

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


def other_programme(query: str) -> bool:
    """A master's in another subject, and no covered subject named beside it."""
    text = query.lower().replace("’", "'")
    return bool(OTHER_PROGRAMME.search(text)) and not (PROGRAMME.search(text) or OWN_SUBJECT.search(text))
