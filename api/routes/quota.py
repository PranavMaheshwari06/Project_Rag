"""GET /quota: how many answers written by the model this client has left today (api.limits). Costs nothing."""

from fastapi import APIRouter, Depends, Request

from api.dependencies import get_llm_client
from api.limits import Quota, client_key, limit_any

router = APIRouter()


@router.get("/quota", dependencies=[Depends(limit_any)])
def quota(request: Request) -> Quota:
    limits = request.app.state.limits
    if not get_llm_client().available:
        return Quota(state="off", left=0, limit=limits.written.per_day, retry_after_s=0)
    return limits.quota(client_key(request))
