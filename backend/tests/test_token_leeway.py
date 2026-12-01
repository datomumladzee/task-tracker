"""Clock tolerance when checking tokens (security.TOKEN_LEEWAY_SECONDS).

The wall clock can step backwards between issuing a token and checking it,
by up to about a second under WSL2. Without a leeway, a token issued just
before such a step reads as "issued in the future" and is refused, which made
tests fail at random with a 401 straight after logging in. These tests issue
tokens with a shifted clock instead of waiting for a real clock step.
"""

from datetime import datetime, timedelta, timezone

import jwt
import pyotp
import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.security import ALGORITHM, TOKEN_LEEWAY_SECONDS, decode_token
from app.users.service import get_user_by_email


def _token(sub: int | str, token_type: str, *, iat_shift: float = 0, exp_shift: float = 1800) -> str:
    """A token signed like the real ones, with iat and exp moved by seconds."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(sub),
        "type": token_type,
        "iat": now + timedelta(seconds=iat_shift),
        "exp": now + timedelta(seconds=exp_shift),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def test_the_leeway_is_ten_seconds():
    assert TOKEN_LEEWAY_SECONDS == 10


# ---------------------------------------------------------------------------
# decode_token, both token types
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("token_type", ["access", "pending_2fa"])
def test_a_token_issued_slightly_in_the_future_is_accepted(token_type):
    assert decode_token(_token(7, token_type, iat_shift=2), expected_type=token_type) == "7"


@pytest.mark.parametrize("token_type", ["access", "pending_2fa"])
def test_a_token_issued_well_in_the_future_is_refused(token_type):
    """The leeway is a tolerance, not an open door."""
    assert decode_token(_token(7, token_type, iat_shift=30), expected_type=token_type) is None


@pytest.mark.parametrize("token_type", ["access", "pending_2fa"])
def test_a_token_expired_within_the_leeway_still_works(token_type):
    """The documented cost of the leeway: a few extra seconds of life."""
    assert decode_token(_token(7, token_type, exp_shift=-5), expected_type=token_type) == "7"


@pytest.mark.parametrize("token_type", ["access", "pending_2fa"])
def test_a_token_expired_beyond_the_leeway_is_refused(token_type):
    assert decode_token(_token(7, token_type, exp_shift=-30), expected_type=token_type) is None


def test_the_leeway_does_not_loosen_the_type_check():
    assert decode_token(_token(7, "pending_2fa", iat_shift=2), expected_type="access") is None


# ---------------------------------------------------------------------------
# through the real routes
# ---------------------------------------------------------------------------


async def test_an_access_token_issued_slightly_in_the_future_works_on_a_route(
    client: AsyncClient, register, db
):
    await register("skew@example.com")
    user = await get_user_by_email(db, "skew@example.com")

    me = await client.get(
        "/users/me", headers={"Authorization": f"Bearer {_token(user.id, 'access', iat_shift=2)}"}
    )

    assert me.status_code == 200


async def test_a_pending_2fa_token_issued_slightly_in_the_future_works_on_step_two(
    client: AsyncClient, auth_headers, db
):
    email = "skew2fa@example.com"
    headers = await auth_headers(email)
    secret = (await client.post("/auth/2fa/setup", headers=headers)).json()["secret"]
    await client.post("/auth/2fa/verify", headers=headers, json={"code": pyotp.TOTP(secret).now()})
    user = await get_user_by_email(db, email)

    second = await client.post(
        "/auth/2fa/login",
        json={"pending_token": _token(user.id, "pending_2fa", iat_shift=2, exp_shift=300), "code": pyotp.TOTP(secret).now()},
    )

    assert second.status_code == 200
    assert second.json()["access_token"]
