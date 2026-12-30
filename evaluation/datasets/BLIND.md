# Blind test set

`blind_qa.jsonl` holds 60 questions typed by the maintainer, published before the system was ever run on them. It is
separate from the development set in `README.md`: no setting, prompt or rule may be tuned on it. `scripts/blind_test.py`
runs it once, after the last change to search, prompts and model. The reviewed answers are in the file: drafted with
model assistance from the official pages, then checked row by row by the maintainer, who corrected 29 of the 60. Pages
added to the corpus because of these questions are named in the result, and those questions are also counted separately.
