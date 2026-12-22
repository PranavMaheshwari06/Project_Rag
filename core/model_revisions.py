"""The commit of each retrieval model the committed eval numbers were measured with. The image downloads these commits
(docker/api.Dockerfile) and every load asks for them, so a changed model repo cannot change answers unnoticed. A model
set by EMBED_MODEL or RERANK_MODEL that is not listed loads its latest commit."""

MODEL_REVISIONS = {
    "BAAI/bge-small-en-v1.5": "5c38ec7c405ec4b44b94cc5a9bb96e735b38267a",
    "BAAI/bge-reranker-base": "2cfc18c9415c912f9d8155881c133215df768a70",
}
