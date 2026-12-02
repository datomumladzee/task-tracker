# Task Tracker

A mini Jira for small teams. You create projects, move tasks across a
four-column board, assign them, leave comments and track due dates in a
personal list or calendar. Each project gives its members one of three
roles: admin, standard or viewer.

You can also describe a task in plain English. The AI fills in the title,
due date, priority, project and assignee, and you review the draft before
the app saves it.

Built with FastAPI, PostgreSQL and Next.js.

![A project board with four columns: To do, In progress, In review and Done](docs/screenshots/board.png)

## What it does

- **Projects and boards.** Each project has a board with four columns: To do,
  In progress, In review and Done. A task's status is shown by its column
  color and its icon, and changed from the icon.
- **Roles per project.** Admins manage the project and its people. Standard
  members create, edit and move tasks, and can assign a task only to
  themselves. Viewers read.
- **Task panel.** Edit a task's details, assign it, and discuss it in
  comments.
- **My tasks.** Everything assigned to you across projects, as a list or a
  calendar.
- **Two-factor sign-in.** Optional TOTP with any authenticator app, set up
  from a QR code.
- **Add tasks by typing.** Describe a task in plain words. The app drafts it,
  asks when something is unclear ("Which Anna?"), and creates nothing until
  you confirm.
- **Settings.** Your account, name change, 2FA and sign out.

![The Projects page: three projects with role badges, progress bars and open, overdue and assigned task counts](docs/screenshots/projects.png)

![The Calendar: your tasks from every project on their due dates in December](docs/screenshots/calendar.png)

## How the AI task box works

The model only proposes. It never touches the database and never produces an
id.

1. **Parse.** `POST /intake/parse` sends the sentence to Gemini and gets back
   a structured draft. People and projects come back as the words you used,
   like `"Nino"` or `"the auth project"`.
2. **Resolve.** My own code (`backend/app/intake/resolver.py`) turns those
   words into real projects and people, using only the ones you can see. Each
   one ends as *resolved*, *ambiguous* (with choices) or *unknown* (with a
   question).
3. **Confirm.** `POST /intake/drafts/{id}/confirm` checks everything again,
   since memberships and roles can change, then creates the task through the
   same service function as the normal task endpoint. So the AI path follows
   exactly the same rules.

![An AI draft from "fix the checkout bug by friday, high priority, give it to Sandro": title, due date, priority and project are filled in, and the app asks who Sandro is because nobody by that name is in the project](docs/screenshots/ai-draft.png)

**Evals.** `backend/tests/evals/cases.yaml` holds 25 sentences with the
answers I believe are right, run against the real model. The latest run
(2 December 2026, `gemini-3.5-flash-lite`) passed 25 of 25, with a median
latency of 685 ms and about 283 input and 66 output tokens per request. Results are saved in
`backend/tests/evals/results/`.

Example sentences (from the eval cases):

```
ship auth docs by friday, high priority, assign to me

fix the crash in the mobile app tomorrow, give it to giorgi

low priority: tidy up the readme in auth api

dark mode for the mobile app, already in progress

remind Anna to review the billing PR tomorrow
```

If the main model is busy or slow, the app tries fallback models in order,
and each user is limited to 10 parses a minute so one person cannot use up the
shared free quota.

## Security

- **Passwords** hashed with Argon2id.
- **Sessions** are short-lived JWTs (HS256, 30 minutes). With 2FA on, the
  password step returns a 5-minute token that only the code step accepts.
- **Guessing limits** on sign-in, the 2FA code, turning 2FA off, and sign-up.
- **Permission checks in the backend** on every route. The frontend only
  hides what you cannot do. Someone outside a project gets 404, not 403, so
  project ids cannot be probed.
- **Secrets** stay out of responses by design: separate read schemas, so a
  password hash or 2FA secret can never be serialized.

## Stack

| | |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy 2 (async), Alembic, Pydantic 2 |
| Database | PostgreSQL 16 |
| AI | Google Gemini through the `google-genai` SDK, isolated in `core/llm.py` |
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Tests | pytest with a real Postgres test database |
| Dev setup | Docker Compose |

## Requirements

- Docker with Docker Compose
- `make` (optional, the commands below also work as plain `docker compose`)
- A free **Gemini API key** from [Google AI Studio](https://aistudio.google.com),
  only for the AI box. Everything else works without one.

## Setup

```bash
git clone https://github.com/datomumladzee/task-tracker.git
cd task-tracker
cp backend/.env.example backend/.env
```

`backend/.env` settings:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection. Required. The value in `.env.example` already matches `docker-compose.yml`. |
| `SECRET_KEY` | Signs the login tokens. Required. Generate one with `openssl rand -hex 32`. |
| `GEMINI_API_KEY` | Gemini API key. Needed only for the AI box. |

Everything else has defaults in `backend/app/core/config.py`.

## Run it

```bash
make dev                  # or, without make: docker compose up --build
```

The first run takes several minutes while Docker installs the Python and npm
packages. Later starts are quick. The backend creates or updates the database
tables on every start, so there is no separate migration step.

Then open:

- App: http://localhost:3000
- API docs: http://localhost:8000/docs

`make stop` stops it. `make logs` follows the logs.

### Reset the database

```bash
docker compose down -v    # removes the containers and the database volume
make dev                  # starts again and recreates the tables
```

This deletes every account, project and task and starts from empty tables.

## Tests

```bash
make test    # 381 tests against a throwaway tracker_test database
make eval    # the 25 AI cases against the real model (uses your Gemini quota)

docker compose exec frontend npm run lint        # frontend lint
docker compose exec frontend npx tsc --noEmit    # frontend type check
```

Each test runs inside a transaction that is rolled back afterwards, so tests
never see each other's data and can run in any order. The AI is replaced by a
fake in the normal suite. Only `make eval` calls Google.

## Project layout

```
backend/
  app/
    auth/       sign-up, sign-in, 2FA, guessing limits
    users/      accounts, /users/me
    projects/   projects, members, roles
    tasks/      tasks, comments, board order
    intake/     the AI task box: parser, resolver, confirm
    core/       config, database, security, the LLM client
  migrations/   Alembic
  tests/        pytest suite, plus evals/
frontend/
  app/          pages: projects, board, my tasks, settings, sign-in
  components/   board, task panel, AI box, shared UI
  lib/          API client, permissions, validation
```

## API

Sign-up and sign-in are open; every other route needs a signed-in user, and
project routes also check your role there (viewer, standard or admin).
Someone outside a project gets 404 for all of its routes. The full list of
routes is at http://localhost:8000/docs while the app runs.

## Decisions worth a look

- **Ids never come from the model.** The resolver is the only place an AI
  task gets a project or a person, and it only offers what the user can see.
- **One service function per write.** The REST endpoint and the AI confirm
  step call the same `create_task`, so there is one set of rules to test.
- **Board order without renumbering.** Tasks keep a float position, and a
  move takes the midpoint between neighbours. The column is renumbered only
  when gaps get too small (`tasks/position.py`).
- **Clock-safe tokens.** Token checks allow 10 seconds of clock difference,
  after a random test failure turned out to be the WSL2 clock stepping
  backwards.

## Simplifications

- **No drag and drop.** A task changes column through its status icon, which
  opens a list of statuses.
- **Roles are per project.** Users also have a site-wide `role` column
  (admin or member), but nothing uses it yet.
- **Adding people needs an existing account.** Adding someone to a project
  sends no invite or email.

## Known limits

- Not hosted yet.
- No recovery codes for 2FA.
- The 2FA secret is stored as plain text in the database. It should be
  encrypted at rest before real users rely on it.
- Rate limits are kept in memory, per server process. Running several copies
  would need a shared store such as Redis.
- Email addresses cannot be changed.
- The sign-in token is kept in the browser's localStorage so a refresh does
  not log you out. A script injected through an XSS bug could read it; an
  httpOnly cookie would not have that risk.
- The AI box has no "is this a task?" check. Any sentence becomes a draft
  with a title. You still review every draft before it is saved.

---

Made by Davit Mumladze · [davitmumladze.vercel.app](https://davitmumladze.vercel.app)
