import hashlib
import json
import secrets
import threading
import time
from collections import defaultdict, deque

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_hasher = PasswordHasher()  # Argon2id with library defaults
_DUMMY = _hasher.hash("archflow-timing-equalizer")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(stored: str | None, password: str) -> bool:
    """Always performs one Argon2 verification so unknown emails cost the same."""
    try:
        _hasher.verify(stored or _DUMMY, password)
        return stored is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def canonical(value) -> str:
    """Canonical JSON. Rejects NaN and Infinity, which PostgreSQL JSONB cannot store."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def content_hash(value) -> str:
    return hashlib.sha256(canonical(value).encode()).hexdigest()


class RateLimiter:
    """In-process sliding window. Valid for one API process; see docs for the multi-process limit."""

    def __init__(self):
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int, window_s: float = 60.0) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > window_s:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            if len(self._hits) > 50000:  # bound memory
                for k in [k for k, v in self._hits.items() if not v][:10000]:
                    del self._hits[k]
            return True

    def reset(self):
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()
