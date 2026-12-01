"""Task endpoints over real HTTP, with the permission rules that matter:
anyone on the project can edit, only admins delete."""

from types import SimpleNamespace

import pytest
from httpx import AsyncClient


@pytest.fixture
async def board(client: AsyncClient, auth_headers):
    headers, ids = {}, {}
    for who in ("admin", "standard", "viewer", "outsider"):
        headers[who] = await auth_headers(f"{who}@example.com")
        ids[who] = (await client.get("/users/me", headers=headers[who])).json()["id"]

    pid = (await client.post("/projects", json={"name": "Board"}, headers=headers["admin"])).json()["id"]
    for who in ("standard", "viewer"):
        await client.post(
            f"/projects/{pid}/members",
            json={"email": f"{who}@example.com", "role": who},
            headers=headers["admin"],
        )

    url = f"/projects/{pid}/tasks"
    tasks = {
        name: (await client.post(url, json={"title": name}, headers=headers["admin"])).json()
        for name in ("a", "b", "c")
    }
    return SimpleNamespace(pid=pid, url=url, h=headers, ids=ids, tasks=tasks)


async def _titles(client, board, headers=None):
    response = await client.get(board.url, headers=headers or board.h["viewer"])
    return [t["title"] for t in response.json()]


# ---------------------------------------------------------------------------
# permissions
# ---------------------------------------------------------------------------


async def test_viewer_can_read(client: AsyncClient, board):
    assert (await client.get(board.url, headers=board.h["viewer"])).status_code == 200


async def test_viewer_cannot_write(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]

    create = await client.post(board.url, json={"title": "x"}, headers=board.h["viewer"])
    edit = await client.patch(f"{board.url}/{tid}", json={"title": "x"}, headers=board.h["viewer"])
    move = await client.post(f"{board.url}/{tid}/move", json={}, headers=board.h["viewer"])

    assert [create.status_code, edit.status_code, move.status_code] == [403, 403, 403]


async def test_standard_can_write_but_not_delete(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]

    created = await client.post(board.url, json={"title": "new"}, headers=board.h["standard"])
    edited = await client.patch(f"{board.url}/{tid}", json={"title": "edited"}, headers=board.h["standard"])
    deleted = await client.delete(f"{board.url}/{tid}", headers=board.h["standard"])

    assert created.status_code == 201
    assert edited.status_code == 200
    assert deleted.status_code == 403


async def test_admin_deletes(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]

    assert (await client.delete(f"{board.url}/{tid}", headers=board.h["admin"])).status_code == 204
    assert (await client.get(f"{board.url}/{tid}", headers=board.h["admin"])).status_code == 404


async def test_outsider_gets_404(client: AsyncClient, board):
    assert (await client.get(board.url, headers=board.h["outsider"])).status_code == 404


# ---------------------------------------------------------------------------
# create and edit
# ---------------------------------------------------------------------------


async def test_create_defaults_and_creator(client: AsyncClient, board):
    body = (await client.post(board.url, json={"title": "fresh"}, headers=board.h["standard"])).json()

    assert body["status"] == "todo"
    assert body["priority"] == "medium"
    assert body["assignee"] is None
    assert body["created_by_id"] == board.ids["standard"]


async def test_assign_a_member(client: AsyncClient, board):
    body = (await client.post(
        board.url,
        json={"title": "assigned", "assignee_id": board.ids["viewer"]},
        headers=board.h["admin"],
    )).json()

    assert body["assignee"]["email"] == "viewer@example.com"
    assert set(body["assignee"]) == {"id", "email", "full_name"}


async def test_assigning_an_outsider_is_422(client: AsyncClient, board):
    response = await client.post(
        board.url,
        json={"title": "x", "assignee_id": board.ids["outsider"]},
        headers=board.h["admin"],
    )
    assert response.status_code == 422


async def test_edit_is_partial_and_status_is_ignored(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]
    await client.patch(f"{board.url}/{tid}", json={"description": "keep"}, headers=board.h["admin"])

    body = (await client.patch(
        f"{board.url}/{tid}",
        json={"title": "renamed", "status": "done"},
        headers=board.h["admin"],
    )).json()

    assert body["title"] == "renamed"
    assert body["description"] == "keep"
    # status is not part of TaskUpdate, so it never reaches the task.
    assert body["status"] == "todo"


async def test_task_from_another_project_is_404(client: AsyncClient, board):
    other = (await client.post("/projects", json={"name": "Other"}, headers=board.h["admin"])).json()["id"]
    elsewhere = (await client.post(
        f"/projects/{other}/tasks", json={"title": "theirs"}, headers=board.h["admin"]
    )).json()["id"]

    assert (await client.get(f"{board.url}/{elsewhere}", headers=board.h["admin"])).status_code == 404


# ---------------------------------------------------------------------------
# moving
# ---------------------------------------------------------------------------


async def test_move_before_reorders_the_column(client: AsyncClient, board):
    response = await client.post(
        f"{board.url}/{board.tasks['c']['id']}/move",
        json={"before_task_id": board.tasks["a"]["id"]},
        headers=board.h["standard"],
    )

    assert response.status_code == 200
    assert await _titles(client, board) == ["c", "a", "b"]


async def test_move_to_another_column(client: AsyncClient, board):
    body = (await client.post(
        f"{board.url}/{board.tasks['b']['id']}/move",
        json={"status": "done"},
        headers=board.h["standard"],
    )).json()

    assert body["status"] == "done"
    todo = await client.get(f"{board.url}?status=todo", headers=board.h["viewer"])
    assert [t["title"] for t in todo.json()] == ["a", "c"]


async def test_move_against_a_task_in_another_column_is_422(client: AsyncClient, board):
    await client.post(
        f"{board.url}/{board.tasks['c']['id']}/move",
        json={"status": "done"},
        headers=board.h["admin"],
    )

    response = await client.post(
        f"{board.url}/{board.tasks['a']['id']}/move",
        json={"after_task_id": board.tasks["c"]["id"]},
        headers=board.h["admin"],
    )
    assert response.status_code == 422


async def test_both_anchors_at_once_is_rejected_by_the_schema(client: AsyncClient, board):
    response = await client.post(
        f"{board.url}/{board.tasks['a']['id']}/move",
        json={"before_task_id": board.tasks["b"]["id"], "after_task_id": board.tasks["c"]["id"]},
        headers=board.h["admin"],
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# only an active member can be assigned
# ---------------------------------------------------------------------------


async def _disable(db, email: str) -> None:
    from sqlalchemy import update

    from app.users.models import User

    await db.execute(update(User).where(User.email == email).values(is_active=False))
    await db.commit()


async def test_assigning_a_disabled_member_on_create_is_422(client: AsyncClient, board, db):
    await _disable(db, "standard@example.com")

    response = await client.post(
        board.url, json={"title": "x", "assignee_id": board.ids["standard"]}, headers=board.h["admin"]
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "Assignee's account is disabled"


async def test_assigning_a_disabled_member_on_update_is_422(client: AsyncClient, board, db):
    await _disable(db, "standard@example.com")

    response = await client.patch(
        f"{board.url}/{board.tasks['a']['id']}", json={"assignee_id": board.ids["standard"]}, headers=board.h["admin"]
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "Assignee's account is disabled"


async def test_a_task_whose_assignee_was_disabled_can_still_be_edited(client: AsyncClient, board, db):
    """The rule applies when choosing an assignee, not to every later edit."""
    url = f"{board.url}/{board.tasks['a']['id']}"
    await client.patch(url, json={"assignee_id": board.ids["standard"]}, headers=board.h["admin"])
    await _disable(db, "standard@example.com")

    renamed = await client.patch(url, json={"title": "renamed"}, headers=board.h["admin"])
    assert renamed.status_code == 200
    assert renamed.json()["assignee"]["id"] == board.ids["standard"]

    cleared = await client.patch(url, json={"assignee_id": None}, headers=board.h["admin"])
    assert cleared.status_code == 200
    assert cleared.json()["assignee"] is None


# ---------------------------------------------------------------------------
# length limits
# ---------------------------------------------------------------------------


async def test_description_of_exactly_5000_is_accepted(client: AsyncClient, board):
    response = await client.post(
        board.url, json={"title": "Long", "description": "x" * 5000}, headers=board.h["admin"]
    )

    assert response.status_code == 201
    assert len(response.json()["description"]) == 5000


async def test_description_over_5000_is_rejected_on_create(client: AsyncClient, board):
    response = await client.post(
        board.url, json={"title": "Too long", "description": "x" * 5001}, headers=board.h["admin"]
    )

    assert response.status_code == 422


async def test_description_over_5000_is_rejected_on_edit(client: AsyncClient, board):
    tid = next(iter(board.ids.values()))

    response = await client.patch(
        f"{board.url}/{tid}", json={"description": "x" * 5001}, headers=board.h["admin"]
    )

    assert response.status_code == 422


# ---------------------------------------------------------------------------
# who may assign: admins anyone, standard members only "me" or "no one"
# ---------------------------------------------------------------------------

FORBIDDEN = "Only admins can assign tasks to other people"


async def _create(client, board, who, **fields):
    return await client.post(board.url, json={"title": "t", **fields}, headers=board.h[who])


async def _assign(client, board, tid, who, assignee_id):
    return await client.patch(f"{board.url}/{tid}", json={"assignee_id": assignee_id}, headers=board.h[who])


async def test_standard_creates_a_task_for_themselves_or_nobody(client: AsyncClient, board):
    mine = await _create(client, board, "standard", assignee_id=board.ids["standard"])
    nobody = await _create(client, board, "standard", assignee_id=None)

    assert mine.status_code == 201 and mine.json()["assignee"]["id"] == board.ids["standard"]
    assert nobody.status_code == 201 and nobody.json()["assignee"] is None


async def test_standard_cannot_create_a_task_for_someone_else(client: AsyncClient, board):
    response = await _create(client, board, "standard", assignee_id=board.ids["admin"])

    assert response.status_code == 403
    assert response.json()["detail"] == FORBIDDEN


async def test_standard_takes_an_unassigned_task_and_gives_it_back(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]

    taken = await _assign(client, board, tid, "standard", board.ids["standard"])
    given_back = await _assign(client, board, tid, "standard", None)

    assert taken.status_code == 200 and taken.json()["assignee"]["id"] == board.ids["standard"]
    assert given_back.status_code == 200 and given_back.json()["assignee"] is None


async def test_standard_cannot_give_an_unassigned_task_to_someone_else(client: AsyncClient, board):
    response = await _assign(client, board, board.tasks["a"]["id"], "standard", board.ids["viewer"])

    assert response.status_code == 403


async def test_standard_cannot_take_or_clear_someone_elses_task(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]
    await _assign(client, board, tid, "admin", board.ids["admin"])

    take = await _assign(client, board, tid, "standard", board.ids["standard"])
    clear = await _assign(client, board, tid, "standard", None)
    task = (await client.get(f"{board.url}/{tid}", headers=board.h["admin"])).json()

    assert [take.status_code, clear.status_code] == [403, 403]
    assert task["assignee"]["id"] == board.ids["admin"]


async def test_standard_cannot_pass_their_own_task_to_someone_else(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]
    await _assign(client, board, tid, "standard", board.ids["standard"])

    response = await _assign(client, board, tid, "standard", board.ids["admin"])

    assert response.status_code == 403


async def test_standard_still_edits_someone_elses_task_when_the_assignee_is_unchanged(client: AsyncClient, board):
    """The task panel sends only what changed, but a client that sends the
    same assignee back with other edits must not be refused for it."""
    tid = board.tasks["a"]["id"]
    await _assign(client, board, tid, "admin", board.ids["admin"])

    response = await client.patch(
        f"{board.url}/{tid}",
        json={"title": "renamed", "priority": "high", "assignee_id": board.ids["admin"]},
        headers=board.h["standard"],
    )

    assert response.status_code == 200
    assert response.json()["title"] == "renamed"
    assert response.json()["assignee"]["id"] == board.ids["admin"]


async def test_admin_assigns_and_reassigns_anyone(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]

    first = await _assign(client, board, tid, "admin", board.ids["standard"])
    second = await _assign(client, board, tid, "admin", board.ids["viewer"])
    cleared = await _assign(client, board, tid, "admin", None)
    created = await _create(client, board, "admin", assignee_id=board.ids["standard"])

    assert [first.status_code, second.status_code, cleared.status_code, created.status_code] == [200, 200, 200, 201]


async def test_a_refused_assignment_changes_nothing(client: AsyncClient, board):
    tid = board.tasks["a"]["id"]

    response = await client.patch(
        f"{board.url}/{tid}", json={"title": "should not stick", "assignee_id": board.ids["admin"]}, headers=board.h["standard"]
    )
    task = (await client.get(f"{board.url}/{tid}", headers=board.h["admin"])).json()

    assert response.status_code == 403
    assert task["title"] == "a" and task["assignee"] is None


async def test_the_assign_rule_runs_before_the_membership_check(client: AsyncClient, board):
    """A standard member asking for an outsider hears 403, not the 422 that
    would tell them whether that person is in the project."""
    response = await _create(client, board, "standard", assignee_id=board.ids["outsider"])

    assert response.status_code == 403
