# BlogForge backend

FastAPI service that runs a LangGraph pipeline and streams its progress. The API contract is in
[`docs/API.md`](../docs/API.md); interactive docs are at `/docs` while it runs.

## Run it

```sh
cd backend
uv venv --python 3.12
uv pip install -r requirements-dev.txt
uv run --no-project uvicorn app.main:app --reload --no-proxy-headers
```

It listens on http://localhost:8000. With no `.env` it starts in demo mode: scripted text, no keys, no
network calls. For real articles, copy `.env.example` to `.env` and set `GROQ_API_KEY` (add
`TAVILY_API_KEY` for research and `HUGGINGFACE_API_KEY` or `GOOGLE_API_KEY` for images).

```sh
uv run --no-project pytest
uv run --no-project ruff check . && uv run --no-project ruff format --check .
docker build -t blogforge-api . && docker run -p 8000:8000 blogforge-api
```

## How it is organised

```text
app/
  main.py        app factory, middleware order, startup and shutdown
  core/          settings, logging, errors, request limits, text helpers
  api/           dependencies and routes
  db/            tables, engine, queries (every blog query takes a workspace id)
  schemas/       request and response models
  pipeline/      graph, nodes, prompts, link checks, providers
  services/      jobs, live events, progress, quotas, SEO, refine, export
```

```text
router -> research -> orchestrator -> worker (per section) -> merge
       -> plan_images -> illustrate (per image) -> place_images -> seo
```

- `services/progress.py` is the only writer during a run. Each step is saved and then published under
  one lock, so a snapshot followed by live events never misses or repeats anything.
- `pipeline/providers/base.py` holds the provider protocols, retries, output validation and fallback.
  To add a provider, implement a protocol and choose it in `factory.py`.
- Links that did not come from research are removed from the text (`pipeline/editing.py`).

## Deploying

- **Run one instance with one worker.** Live events reach only clients of the process that owns a run,
  and quota checks assume a single process. The overlap of old and new instances during a deploy is
  safe: each renews a heartbeat on its own runs and leaves the other's alone.
- **Restarts end running jobs.** A clean shutdown marks its own runs as failed at once. After a crash,
  the running or next instance does so within about 70 seconds. Either way they can be retried.
- **Use Postgres on hosts with temporary disks.** Images are stored in the database for the same reason.
- **Set `CORS_ORIGINS`** to the web app's address.
- **Set `TRUSTED_PROXY_HOPS` or `CLIENT_IP_HEADER`** behind a proxy. Without one, all visitors share a
  single per-IP limit.
- Tables, and any new columns that are nullable or have a server default, are added at startup. There is no migration tool yet; add Alembic
  before changing a column.
