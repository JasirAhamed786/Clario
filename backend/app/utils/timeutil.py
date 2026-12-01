"""Time helpers."""

from __future__ import annotations

import datetime as dt


def utcnow() -> dt.datetime:
    """Current UTC time as a naive datetime (what Mongo stores and returns).

    Replaces the deprecated naive-UTC helper without changing stored values."""
    return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
