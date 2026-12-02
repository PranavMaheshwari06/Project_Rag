from pydantic import BaseModel, ConfigDict


class IngestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelt field is an error, not dropped

    # index rebuild embeds the whole corpus, so it's opt-in
    rebuild_indexes: bool = False


class IngestResponse(BaseModel):
    request_id: str
    docs: int
    chunks: int
    indexes_rebuilt: bool
    latency_ms: dict[str, float]
