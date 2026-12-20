"""Single clock for the API so tests can move time without sleeping."""

from datetime import datetime, timedelta, timezone

_skew = timedelta(0)


def now() -> datetime:
    return datetime.now(timezone.utc) + _skew


def advance(seconds: float) -> None:
    global _skew
    _skew += timedelta(seconds=seconds)


def reset() -> None:
    global _skew
    _skew = timedelta(0)
