"""A small per-user rate limit, kept in memory.

Used for the AI quota (one user cannot spend the shared free tier) and for
sign-in guessing (app/auth/limits.py). Each key gets `limit` hits in any
rolling window of `window_seconds`. A sliding window rather than a counter that resets on the
minute, which would let someone make 10 requests at 12:00:59 and 10 more at
12:01:00.

In memory, so it resets when the server restarts and only counts requests to
this one process. That is right for a single local server. Running several
copies of the backend would need the counts somewhere shared, Redis being the
usual choice, or each copy would hand out its own full allowance.
"""

import math
import time
from collections import deque
from collections.abc import Callable


class RateLimiter:
    def __init__(
        self,
        limit: int,
        window_seconds: float,
        clock: Callable[[], float] = time.monotonic,
    ):
        """clock is injectable so tests can move time forward instantly.

        monotonic rather than wall-clock time, so a system clock adjustment
        cannot suddenly forgive or block a whole window.
        """
        self.limit = limit
        self.window = window_seconds
        self._clock = clock
        self._hits: dict[object, deque[float]] = {}
        self._sweep_at = 1000

    def hit(self, key: object) -> int | None:
        """Record one attempt. Returns None if allowed, or whole seconds to wait.

        Safe under asyncio without a lock: nothing in here awaits, so no other
        request can run between the check and the record.

        A refused attempt is not recorded, so retrying early does not push the
        wait further out.
        """
        now = self._clock()
        hits = self._live(key, now)

        if hits is not None and len(hits) >= self.limit:
            # Free again once the oldest hit in the window ages out.
            return max(1, math.ceil(hits[0] + self.window - now))

        self._hits.setdefault(key, deque()).append(now)
        if len(self._hits) >= self._sweep_at:
            self._sweep(now)
        return None

    def refund(self, key: object) -> None:
        """Take back the most recent hit, for an attempt that turned out fine.

        Sign-in counts only failures, but records the attempt up front and
        refunds it on success. Recording after the password check instead
        would let a burst of parallel requests all pass the check first.
        """
        hits = self._hits.get(key)
        if hits:
            hits.pop()
            if not hits:
                del self._hits[key]

    def forget(self, key: object) -> None:
        """Drop every hit for one key."""
        self._hits.pop(key, None)

    def clear(self) -> None:
        """Forget everyone. For tests, which share one process."""
        self._hits.clear()

    def _live(self, key: object, now: float) -> deque[float] | None:
        """The key's hits still inside the window, or None if there are none."""
        hits = self._hits.get(key)
        if hits is None:
            return None
        while hits and hits[0] <= now - self.window:
            hits.popleft()
        if not hits:
            del self._hits[key]
            return None
        return hits

    def _sweep(self, now: float) -> None:
        """Drop keys whose window has emptied.

        A key is otherwise only cleaned when it is used again, so someone
        trying a million made-up emails would leave a million entries.
        """
        for key in list(self._hits):
            self._live(key, now)
        self._sweep_at = max(1000, 2 * len(self._hits))
