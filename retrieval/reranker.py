"""Cross-encoder reranker (bge-reranker-base, CPU). Scores are passed through
a sigmoid explicitly so the refusal threshold in settings.yaml is always
comparing against a stable 0..1 range, whatever the library's default
activation happens to be."""

import numpy as np
from torch.nn import Identity

from core.model_revisions import MODEL_REVISIONS
from retrieval.embeddings import MODEL_LOCK


class Reranker:
    def __init__(self, model_name: str, batch_size: int = 4):
        self.model_name = model_name
        self.batch_size = batch_size
        self._model = None

    def _load(self):
        if self._model is None:
            with MODEL_LOCK:  # see retrieval.embeddings
                if self._model is None:
                    from sentence_transformers import CrossEncoder

                    self._model = CrossEncoder(
                        self.model_name, revision=MODEL_REVISIONS.get(self.model_name), device="cpu", max_length=512)
        return self._model

    def score(self, query: str, texts: list[str]) -> list[float]:
        if not texts:
            return []
        model = self._load()
        # a batch is padded to its longest text, so texts of similar length go together
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
        with MODEL_LOCK:
            logits = model.predict(
                [(query, texts[i]) for i in order],
                batch_size=self.batch_size,
                activation_fct=Identity(),  # raw logits; sigmoid applied once, below
                convert_to_numpy=True,
                show_progress_bar=False,
            )
        scores = np.empty(len(texts), dtype=np.float64)
        scores[order] = np.asarray(logits, dtype=np.float64).reshape(-1)  # back in the caller's order
        return [float(p) for p in 1.0 / (1.0 + np.exp(-scores))]
