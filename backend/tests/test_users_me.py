from httpx import AsyncClient

from app.core.security import create_access_token


async def test_me_without_a_token_is_401(client: AsyncClient):
    response = await client.get("/users/me")

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


async def test_me_with_a_valid_token_returns_the_user(client: AsyncClient, auth_headers):
    headers = await auth_headers("me@example.com")
    response = await client.get("/users/me", headers=headers)

    assert response.status_code == 200
    assert response.json()["email"] == "me@example.com"


async def test_me_never_returns_the_hash(client: AsyncClient, auth_headers):
    headers = await auth_headers()
    body = (await client.get("/users/me", headers=headers)).json()

    assert "hashed_password" not in body


async def test_me_rejects_a_garbage_token(client: AsyncClient):
    response = await client.get(
        "/users/me", headers={"Authorization": "Bearer not-a-real-token"}
    )

    assert response.status_code == 401


async def test_me_rejects_a_tampered_token(client: AsyncClient, auth_headers):
    headers = await auth_headers()
    tampered = headers["Authorization"][:-2] + "xx"

    response = await client.get("/users/me", headers={"Authorization": tampered})

    assert response.status_code == 401


async def test_me_rejects_the_wrong_auth_scheme(client: AsyncClient, auth_headers):
    headers = await auth_headers()
    token = headers["Authorization"].removeprefix("Bearer ")

    response = await client.get("/users/me", headers={"Authorization": f"Basic {token}"})

    assert response.status_code == 401


async def test_me_rejects_an_expired_token(client: AsyncClient, register, db):
    from app.users.service import get_user_by_email

    await register("expired@example.com")
    user = await get_user_by_email(db, "expired@example.com")
    expired = create_access_token(user.id, expires_minutes=-1)

    response = await client.get(
        "/users/me", headers={"Authorization": f"Bearer {expired}"}
    )

    assert response.status_code == 401


async def test_me_rejects_a_pending_2fa_token(client: AsyncClient, register, db):
    """A half authenticated caller must not reach a protected route. This is
    the type claim doing its job."""
    from app.users.service import get_user_by_email

    await register("half@example.com")
    user = await get_user_by_email(db, "half@example.com")
    pending = create_access_token(user.id, token_type="pending_2fa")

    response = await client.get(
        "/users/me", headers={"Authorization": f"Bearer {pending}"}
    )

    assert response.status_code == 401


async def test_token_stops_working_when_the_user_is_deleted(
    client: AsyncClient, auth_headers, db
):
    """A signed token cannot be recalled, so the database lookup in
    get_current_user is the only thing that makes deletion effective."""
    from sqlalchemy import delete

    from app.users.models import User

    headers = await auth_headers("doomed@example.com")
    assert (await client.get("/users/me", headers=headers)).status_code == 200

    await db.execute(delete(User).where(User.email == "doomed@example.com"))
    await db.commit()

    assert (await client.get("/users/me", headers=headers)).status_code == 401


async def test_token_stops_working_when_the_user_is_disabled(
    client: AsyncClient, auth_headers, db
):
    from sqlalchemy import update

    from app.users.models import User

    headers = await auth_headers("suspend@example.com")

    await db.execute(
        update(User).where(User.email == "suspend@example.com").values(is_active=False)
    )
    await db.commit()

    response = await client.get("/users/me", headers=headers)

    assert response.status_code == 401
    assert response.json()["detail"] == "Inactive user"


# ---------------------------------------------------------------------------
# PATCH /users/me: change your own full name
# ---------------------------------------------------------------------------


async def _rename(client, headers, full_name):
    return await client.patch("/users/me", json={"full_name": full_name}, headers=headers)


async def test_rename_changes_the_name_and_returns_the_user(client: AsyncClient, auth_headers):
    headers = await auth_headers("rename@example.com")

    response = await _rename(client, headers, "Nino Beridze")
    me = await client.get("/users/me", headers=headers)

    assert response.status_code == 200
    assert response.json()["full_name"] == "Nino Beridze"
    assert response.json()["email"] == "rename@example.com"
    assert "hashed_password" not in response.json()
    assert me.json()["full_name"] == "Nino Beridze"


async def test_rename_trims_spaces_at_the_ends(client: AsyncClient, auth_headers):
    headers = await auth_headers("trim@example.com")

    response = await _rename(client, headers, "   Nino Beridze  ")

    assert response.json()["full_name"] == "Nino Beridze"


async def test_rename_refuses_blank_names(client: AsyncClient, auth_headers):
    headers = await auth_headers("blank@example.com")

    empty = await _rename(client, headers, "")
    spaces = await _rename(client, headers, "    ")
    me = await client.get("/users/me", headers=headers)

    assert [empty.status_code, spaces.status_code] == [422, 422]
    assert me.json()["full_name"] == "Test User"


async def test_rename_allows_exactly_255_and_refuses_256(client: AsyncClient, auth_headers):
    headers = await auth_headers("long@example.com")

    ok = await _rename(client, headers, "x" * 255)
    too_long = await _rename(client, headers, "x" * 256)

    assert ok.status_code == 200
    assert too_long.status_code == 422


async def test_rename_requires_login(client: AsyncClient):
    response = await client.patch("/users/me", json={"full_name": "Nobody"})

    assert response.status_code == 401


async def test_rename_changes_only_your_own_account(client: AsyncClient, auth_headers):
    mine = await auth_headers("mine@example.com")
    theirs = await auth_headers("theirs@example.com")

    await _rename(client, mine, "Changed Name")

    assert (await client.get("/users/me", headers=theirs)).json()["full_name"] == "Test User"


async def test_rename_cannot_change_email_or_role(client: AsyncClient, auth_headers):
    """Extra fields are ignored: only full_name is ever written."""
    headers = await auth_headers("fields@example.com")

    response = await client.patch(
        "/users/me",
        json={"full_name": "Still Me", "email": "other@example.com", "role": "admin", "is_active": False},
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["email"] == "fields@example.com"
    assert response.json()["role"] == "member"
    assert response.json()["is_active"] is True


async def test_teammates_see_the_new_name(client: AsyncClient, auth_headers):
    admin = await auth_headers("lead@example.com")
    member = await auth_headers("teammate@example.com")
    pid = (await client.post("/projects", json={"name": "Team"}, headers=admin)).json()["id"]
    await client.post(f"/projects/{pid}/members", json={"email": "teammate@example.com"}, headers=admin)

    await _rename(client, member, "Renamed Teammate")
    members = (await client.get(f"/projects/{pid}/members", headers=admin)).json()

    assert "Renamed Teammate" in [m["user"]["full_name"] for m in members]
