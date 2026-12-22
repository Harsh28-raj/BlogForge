# Development

## Set up

You need Python 3.12, Node.js 24.15 or newer (22.22.2 or newer in version 22 also works) and Git. API keys are not needed.

**Windows**

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

This creates `backend\.venv`, installs both sets of dependencies, copies each `.env.example` to `.env`, and starts both apps. Later runs skip what is already done. Ctrl+C stops both.

| Option | Effect |
|---|---|
| `-SetupOnly` | Install and stop |
| `-BackendOnly` | Start only the API |
| `-FrontendOnly` | Start only the web app |

**macOS and Linux**

```bash
make setup
make dev
```

Run `make` to list the other targets.

**By hand**

```bash
cd backend
python3.12 -m venv .venv              # Windows: py -3.12 -m venv .venv
source .venv/bin/activate             # Windows: .venv\Scripts\activate
pip install -r requirements.txt -r requirements-dev.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend
npm ci
cp .env.example .env
npm run dev
```

| Address | What it is |
|---|---|
| <http://localhost:5173> | Web app |
| <http://localhost:8000/docs> | Interactive API reference |
| <http://localhost:8000/api/v1/health> | Health check |

The database is a file, `backend/data/blogforge.db`. Delete it to start empty. A reload of the backend ends any article being written, as a deploy does.

### Work on the frontend alone

```bash
cd frontend
npm run dev:mock
```

This starts the web app with a mock API on port 8010, so no Python is needed. The mock lives in `frontend/mock/` and follows `API.md`.

## Checks

CI runs these on every pull request, for the parts that changed. Run them before you push.

| Backend, from `backend/` | |
|---|---|
| `ruff check .` | Lint |
| `ruff format --check .` | Formatting. `ruff format .` fixes it |
| `pytest` | Tests. No network or keys |

| Frontend, from `frontend/` | |
|---|---|
| `npm run lint` | ESLint, with accessibility rules. Warnings fail |
| `npm run typecheck` | TypeScript |
| `npm test` | Vitest |
| `npm run build` | Production build |
| `npm run test:e2e` | Playwright. Run `npx playwright install chromium` once first |

`make check` runs everything except the browser tests. CI also builds the Docker images, starts the Compose stack in demo mode with Postgres, and checks that both apps answer.

To check a change against Postgres yourself, use `docker compose up --build`.

## How the code is organised

[ARCHITECTURE.md](ARCHITECTURE.md) explains the backend and how a run works. In the frontend:

| Path | What it holds |
|---|---|
| `src/routes.tsx` | Every page and its address |
| `src/features/` | One folder for each part of the product: `landing`, `composer`, `blog`, `library`, `insights`, `settings` |
| `src/components/ui/` | Buttons, dialogs, fields and other shared controls |
| `src/components/layout/` | The app frame, navigation and command palette |
| `src/lib/api/` | Types from `API.md`, the HTTP client and the queries |
| `src/lib/sse.ts`, `run-stream.ts`, `run-state.ts` | Reading live events, reconnecting, and applying each event to the blog |
| `src/styles/tokens.css` | Colours and other design values, for light and dark |

## Conventions

- **The contract comes first.** Edit `docs/API.md`, then `backend/app/schemas/blog.py` and `frontend/src/lib/api/types.ts`. JSON uses `snake_case` on both sides.
- **Errors the user sees** say what happened and what to do. Raise `ApiError` in a route or service and `ProviderError` in a provider. Never pass on a provider's own message.
- **Database access** goes through `app/db/repository.py`. A function that reads a blog for a request takes the workspace id.
- **Changing a run** goes through `Progress`. It saves and publishes as one step. Writing to the row directly would break live updates.
- **Prompts** live in `app/pipeline/prompts.py`.
- **Colours** come from tokens. Status is never shown by colour alone.
- **Comments** say why, not what.

## Common tasks

### Add a setting

1. Add a field to `Settings` in `backend/app/core/config.py`, with a default that works.
2. Add it to `backend/.env.example` and [CONFIGURATION.md](CONFIGURATION.md).
3. If a deployment must set it, add it to `render.yaml`.

### Add a provider

The protocols are at the top of `backend/app/pipeline/providers/base.py`: `LLMProvider`, `SearchProvider` and `ImageProvider`.

1. Create `providers/your_provider.py` with a class that has the methods of one protocol.
   - A text model needs `name`, `structured(prompt, schema)`, which returns JSON text, and `stream(prompt)`, which yields text. Validation, retries and fallback are done for you.
   - An image provider passes its bytes through `normalise_image`.
2. Turn off the SDK's own retries. Those cannot be cancelled.
3. Turn every exception into a `ProviderError` with a message that is safe to show. Set `retryable` for timeouts, 429 and 5xx, and `retry_after` when the provider gives one. `groq.py` is a good model.
4. Add its key to `Settings`, and also to `Settings.secrets` so that it is removed from logs.
5. Choose it in `providers/factory.py`. Text models are tried in the order of the list there.
6. For an image provider, add its name to `ImageProvider.name` and `IMAGE_PROVIDER`, to `Config.image_provider` in `API.md`, the schema and the frontend types, and to its label in the settings page.
7. Test success, a rate limit, a rejected key and an empty reply, with the network call replaced.

### Add a stage to the pipeline

A stage is part of the contract, because the interface shows it.

1. Add it to `Stage` in `docs/API.md`, in order.
2. Backend: add it to `Stage` and `STAGES` in `schemas/blog.py`.
3. Write the node in `app/pipeline/nodes/`. It must mark its stage `active` and then `done`, or `skipped`. Call the model through `runtime.context.providers`, and record results through `runtime.context.progress`.
4. Decide what happens if it fails. A stage that only improves the article should catch `ProviderError`, log it and continue, as `seo` does.
5. Connect it in `app/pipeline/graph.py`.
6. If it calls the model, add a prompt in `prompts.py`, add its name to `Prompt.task`, and give the demo model an answer in `providers/demo.py`. Demo mode and the tests fail without one.
7. Frontend: add it to `Stage` in `lib/api/types.ts` and to the labels in `lib/labels.ts`, and update the mock.
8. If it stores something new, add a column that is nullable or has a server default. See the next section.

Work that needs no visible stage can be a node inside an existing one, as `merge` is for editing.

### Change the database

New tables are created at startup, and so are new columns that allow null. Give such a column no server default, and make the code accept null for older rows.

Anything else, such as renaming a column, changing its type or making it required, is not applied. There is no migration tool yet, so the first change of that kind should add Alembic, with an initial migration that matches the current tables.

### Update dependencies

Dependabot opens grouped pull requests. Backend versions are ranges in `requirements.txt`. The frontend is pinned by `package-lock.json`, so commit that file with every change.
