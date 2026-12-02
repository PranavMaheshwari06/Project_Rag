from fastapi import APIRouter, Depends

from api.limits import limit_any

from api.dependencies import require_admin
from core.config import get_settings
from evaluation.runner import run_benchmark
from schemas.eval import BenchmarkResult

router = APIRouter(dependencies=[Depends(limit_any), Depends(require_admin)], include_in_schema=False)  # limited: no free token guessing


@router.post("/evaluate", response_model=BenchmarkResult)
def evaluate() -> BenchmarkResult:
    # runs the full 4-way benchmark; slow-ish on CPU but bounded by the gold set size
    return run_benchmark(get_settings())
