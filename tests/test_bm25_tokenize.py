from retrieval.bm25_index import tokenize


def test_question_words_drop_and_plurals_fold():
    assert tokenize("What are the semester fees for studies at TUM?") == ["semester", "fee", "study", "tum"]


def test_meaningful_short_words_and_singular_endings_stay():
    assert tokenize("part-time full status basis process APS") == ["part", "time", "full", "status", "basis",
                                                                    "process", "aps"]


def test_identifier_keeps_whole_and_parts():
    assert tokenize("BackgroundTasks") == ["backgroundtask", "background", "task"]
