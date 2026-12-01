"""Limits on guessing passwords and 2FA codes. See app/auth/limits.py."""

import pyotp
import pytest
from httpx import ASGITransport, AsyncClient

from app.auth import limits
from app.main import app
from app.users.service import get_user_by_email
from tests.conftest import DEFAULT_PASSWORD

WRONG = "wrong-password!!"


@pytest.fixture
def from_ip(client: AsyncClient):
    """A client calling from another IP. Shares the test database through the
    override the client fixture installed."""

    def _from_ip(ip: str) -> AsyncClient:
        return AsyncClient(transport=ASGITransport(app=app, client=(ip, 123)), base_url="http://test")

    return _from_ip


async def _login(client: AsyncClient, email: str, password: str):
    return await client.post("/auth/login", json={"email": email, "password": password})


# ---------------------------------------------------------------------------
# login, per email and IP
# ---------------------------------------------------------------------------


async def test_ten_wrong_passwords_block_even_the_right_one(client: AsyncClient, register):
    await register("victim@example.com")
    for _ in range(10):
        assert (await _login(client, "victim@example.com", WRONG)).status_code == 401

    response = await _login(client, "victim@example.com", DEFAULT_PASSWORD)

    assert response.status_code == 429
    assert response.json()["detail"] == "Too many sign-in attempts. Try again in 15 minutes."
    assert 0 < int(response.headers["Retry-After"]) <= 15 * 60


async def test_a_blocked_unknown_email_looks_like_a_blocked_real_one(client: AsyncClient, register):
    """The limit must not become a way to ask whether an address exists."""
    await register("real@example.com")
    for email in ("real@example.com", "ghost@example.com"):
        for _ in range(10):
            await _login(client, email, WRONG)

    real = await _login(client, "real@example.com", WRONG)
    ghost = await _login(client, "ghost@example.com", WRONG)

    assert real.status_code == ghost.status_code == 429
    assert real.json() == ghost.json()
    assert real.headers.keys() == ghost.headers.keys()


async def test_an_attacker_does_not_lock_out_the_owner_on_another_ip(client: AsyncClient, register, from_ip):
    await register("victim@example.com")
    for _ in range(11):
        await _login(client, "victim@example.com", WRONG)

    async with from_ip("10.0.0.2") as owner:
        response = await _login(owner, "victim@example.com", DEFAULT_PASSWORD)

    assert response.status_code == 200


async def test_a_right_password_resets_the_count(client: AsyncClient, register):
    await register("typo@example.com")
    for _ in range(9):
        await _login(client, "typo@example.com", WRONG)
    assert (await _login(client, "typo@example.com", DEFAULT_PASSWORD)).status_code == 200

    for _ in range(9):
        assert (await _login(client, "typo@example.com", WRONG)).status_code == 401


async def test_the_email_is_counted_in_any_letter_case(client: AsyncClient, register):
    await register("case@example.com")
    for i in range(10):
        await _login(client, "CASE@example.com" if i % 2 else "case@example.com", WRONG)

    assert (await _login(client, "Case@Example.com", DEFAULT_PASSWORD)).status_code == 429


# ---------------------------------------------------------------------------
# login, per email from every IP
# ---------------------------------------------------------------------------


async def test_guesses_spread_over_many_ips_are_stopped(client: AsyncClient, register, from_ip, monkeypatch):
    monkeypatch.setattr(limits.login_email_limiter, "limit", 3)
    await register("spread@example.com")
    for ip in ("10.0.0.1", "10.0.0.2", "10.0.0.3"):
        async with from_ip(ip) as c:
            assert (await _login(c, "spread@example.com", WRONG)).status_code == 401

    async with from_ip("10.0.0.4") as fresh:
        response = await _login(fresh, "spread@example.com", DEFAULT_PASSWORD)

    assert response.status_code == 429
    assert response.json()["detail"].startswith("Too many sign-in attempts.")


async def test_right_passwords_do_not_count_toward_the_email_limit(client: AsyncClient, register, monkeypatch):
    monkeypatch.setattr(limits.login_email_limiter, "limit", 3)
    await register("often@example.com")

    for _ in range(5):
        assert (await _login(client, "often@example.com", DEFAULT_PASSWORD)).status_code == 200


# ---------------------------------------------------------------------------
# 2FA login
# ---------------------------------------------------------------------------


@pytest.fixture
async def secret(client: AsyncClient, auth_headers, db) -> str:
    """A user, 2fa@example.com, with 2FA switched on. Returns the secret."""
    headers = await auth_headers("2fa@example.com")
    value = (await client.post("/auth/2fa/setup", headers=headers)).json()["secret"]
    await client.post("/auth/2fa/verify", headers=headers, json={"code": pyotp.TOTP(value).now()})
    user = await get_user_by_email(db, "2fa@example.com")
    await db.refresh(user)
    return value


def _wrong(secret: str) -> str:
    return f"{(int(pyotp.TOTP(secret).now()) + 500_000) % 1_000_000:06d}"


async def _pending(client: AsyncClient) -> str:
    return (await _login(client, "2fa@example.com", DEFAULT_PASSWORD)).json()["pending_token"]


async def _code(client: AsyncClient, token: str, code: str):
    return await client.post("/auth/2fa/login", json={"pending_token": token, "code": code})


async def test_five_wrong_codes_kill_the_pending_token(client: AsyncClient, secret):
    token = await _pending(client)
    for _ in range(5):
        assert (await _code(client, token, _wrong(secret))).status_code == 401

    response = await _code(client, token, pyotp.TOTP(secret).now())

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid or expired session, sign in again"


async def test_new_pending_tokens_do_not_reset_the_user_count(client: AsyncClient, secret):
    """Someone with the password can sign in again for a new token, so wrong
    codes are counted per user too."""
    for _ in range(2):
        token = await _pending(client)
        for _ in range(5):
            await _code(client, token, _wrong(secret))

    response = await _code(client, await _pending(client), pyotp.TOTP(secret).now())

    assert response.status_code == 429
    assert response.json()["detail"] == "Too many wrong codes. Try again in 60 minutes."


async def test_a_right_code_resets_the_user_count(client: AsyncClient, secret):
    token = await _pending(client)
    for _ in range(5):
        await _code(client, token, _wrong(secret))
    token = await _pending(client)
    for _ in range(4):
        await _code(client, token, _wrong(secret))
    assert (await _code(client, token, pyotp.TOTP(secret).now())).status_code == 200

    token = await _pending(client)
    for _ in range(5):
        assert (await _code(client, token, _wrong(secret))).json()["detail"] == "Invalid code"


# ---------------------------------------------------------------------------
# turning 2FA off, and register
# ---------------------------------------------------------------------------


async def test_five_wrong_tries_block_turning_2fa_off(client: AsyncClient, secret, db):
    token = await _pending(client)
    access = (await _code(client, token, pyotp.TOTP(secret).now())).json()["access_token"]
    headers = {"Authorization": f"Bearer {access}"}
    for _ in range(5):
        response = await client.post("/auth/2fa/disable", headers=headers, json={"password": WRONG, "code": _wrong(secret)})
        assert response.status_code == 400

    response = await client.post(
        "/auth/2fa/disable", headers=headers, json={"password": DEFAULT_PASSWORD, "code": pyotp.TOTP(secret).now()}
    )

    assert response.status_code == 429
    assert response.json()["detail"] == "Too many wrong attempts. Try again in 15 minutes."


async def test_five_sign_ups_per_ip_then_429(register, from_ip):
    for i in range(5):
        assert (await register(f"new{i}@example.com")).status_code == 201

    blocked = await register("new5@example.com")
    async with from_ip("10.0.0.9") as other:
        elsewhere = await other.post(
            "/auth/register",
            json={"email": "new6@example.com", "password": DEFAULT_PASSWORD, "full_name": "Other"},
        )

    assert blocked.status_code == 429
    assert blocked.json()["detail"] == "Too many sign-up attempts. Try again in 60 minutes."
    assert elsewhere.status_code == 201
