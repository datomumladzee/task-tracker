"""Limits on guessing passwords and 2FA codes.

Each limiter counts failures only, except register, which counts every
attempt. The router records an attempt before checking anything and refunds
it on success (see RateLimiter.refund), so a burst of parallel guesses cannot
all slip past the check.

Login has two layers. Keyed by email plus IP, so an attacker guessing your
password locks out only themselves, not you. And keyed by email alone, set
high enough that a real person never reaches it, to stop a guesser who spreads
out over many IPs. The second one can be used to lock an account out for up to
an hour; that is the accepted price for stopping the spread-out attack.

Nothing here looks at the database, so a blocked login answers the same way,
and as fast, for an email that exists and one that does not.

In memory and per process, like the intake limit. Behind a proxy, uvicorn
needs --proxy-headers or every caller shares the proxy's IP.
"""

import math

from fastapi import HTTPException, Request, status

from app.core.config import settings
from app.core.ratelimit import RateLimiter
from app.core.security import PENDING_2FA_EXPIRE_MINUTES, TOKEN_LEEWAY_SECONDS

login_ip_limiter = RateLimiter(settings.login_ip_limit, settings.login_ip_window_minutes * 60)
login_email_limiter = RateLimiter(settings.login_email_limit, settings.login_email_window_minutes * 60)
# The window covers the token's whole life, so its count never resets early.
totp_token_limiter = RateLimiter(settings.totp_token_limit, PENDING_2FA_EXPIRE_MINUTES * 60 + TOKEN_LEEWAY_SECONDS)
totp_user_limiter = RateLimiter(settings.totp_user_limit, settings.totp_user_window_minutes * 60)
totp_disable_limiter = RateLimiter(settings.totp_disable_limit, settings.totp_disable_window_minutes * 60)
register_limiter = RateLimiter(settings.register_limit, settings.register_window_minutes * 60)

ALL = (
    login_ip_limiter,
    login_email_limiter,
    totp_token_limiter,
    totp_user_limiter,
    totp_disable_limiter,
    register_limiter,
)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def too_many(wait: int, what: str) -> HTTPException:
    """A 429 saying how long to wait, in minutes, plus Retry-After in seconds."""
    minutes = math.ceil(wait / 60)
    unit = "minute" if minutes == 1 else "minutes"
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=f"Too many {what}. Try again in {minutes} {unit}.",
        headers={"Retry-After": str(wait)},
    )
