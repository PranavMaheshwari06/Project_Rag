"""Modified Bavarian formula, the non-binding estimate of a German grade:

    german = 1 + 3 * (best - obtained) / (best - passing)

Works for scales running either way (100 best / 50 passing, or 1.0 best / 4.0
passing). Decimal throughout and no rounding, so a boundary is never decided by
a rounded estimate. An official conversion (e.g. a VPD) outranks this result."""

from decimal import ROUND_CEILING, Decimal

from pydantic import BaseModel

FORMULA = "1 + 3 * (best - obtained) / (best - passing)"


class GradeConversion(BaseModel):
    best: Decimal
    passing: Decimal
    obtained: Decimal
    german: Decimal
    # for display only: two decimals, rounded toward the worse grade (higher is worse on
    # the German scale), so the shown estimate never looks better than the computed one
    german_rounded: Decimal
    formula: str = FORMULA
    estimate: bool = True  # never an official equivalence


def convert_grade(
    best: Decimal, passing: Decimal, obtained: Decimal
) -> GradeConversion:
    best, passing, obtained = Decimal(best), Decimal(passing), Decimal(obtained)
    if best == passing:
        raise ValueError("best and passing grade must differ")
    lo, hi = sorted((best, passing))
    if not lo <= obtained <= hi:
        raise ValueError("obtained grade lies outside the passing range of the scale")
    german = 1 + 3 * (best - obtained) / (best - passing)
    rounded = german.quantize(Decimal("0.01"), rounding=ROUND_CEILING)
    return GradeConversion(best=best, passing=passing, obtained=obtained, german=german, german_rounded=rounded)
