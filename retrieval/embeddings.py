"""Dense embeddings via bge-small on CPU. The sentence-transformers import is
deferred so modules that only need pure logic (chunker, RRF, tests) never pull
in torch."""

import threading

import numpy as np

from core.model_revisions import MODEL_REVISIONS

# bge models want this prefix on queries but not on passages
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "
# One lock for every model load and every model call in the process (load test, 2026-11-30):
# - loads: transformers builds weights on a process-wide meta device, so two loads at once (25 cold API requests, or
#   embedder and reranker together) left broken models behind;
# - calls: torch already uses every core for one forward pass, so parallel calls add no throughput, only activation
#   memory (25 concurrent reranks were OOM-killed at 4 GB). Requests queue here instead.
# Limit: one lock per process; a second worker or a GPU would want a pool sized to the hardware
MODEL_LOCK = threading.Lock()


class Embedder:
    def __init__(self, model_name: str, batch_size: int = 16):
        self.model_name = model_name
        self.batch_size = batch_size
        self._model = None

    def _load(self):
        if self._model is None:
            with MODEL_LOCK:
                if self._model is None:
                    from sentence_transformers import SentenceTransformer

                    self._model = SentenceTransformer(
                        self.model_name, revision=MODEL_REVISIONS.get(self.model_name), device="cpu")
        return self._model

    def encode_passages(self, texts: list[str]) -> np.ndarray:
        model = self._load()
        with MODEL_LOCK:
            vectors = model.encode(
                texts,
                batch_size=self.batch_size,
                normalize_embeddings=True,
                convert_to_numpy=True,
                show_progress_bar=False,
            )
        return vectors.astype(np.float32)

    def count_truncated(self, texts: list[str]) -> int:
        """Passages longer than the model's max_seq_length are silently cut;
        their tail is invisible to dense retrieval."""
        model = self._load()
        lengths = [len(ids) for ids in model.tokenizer(texts, add_special_tokens=True)["input_ids"]]
        return sum(n > model.max_seq_length for n in lengths)

    def encode_query(self, text: str) -> np.ndarray:
        return self.encode_passages([QUERY_PREFIX + text])[0]
