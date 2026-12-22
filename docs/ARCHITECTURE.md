# Architecture

BlogForge turns a topic into a researched, illustrated article. This page explains how the parts fit together and why they are built this way. The HTTP contract is in [API.md](API.md).

## Components

```mermaid
flowchart LR
  subgraph browser[Browser]
    web["React app<br/>frontend/"]
  end
  subgraph api["API process, backend/"]
    routes[FastAPI routes]
    jobs["Job manager<br/>thread pool"]
    pipe["LangGraph pipeline"]
    hub["Event hub<br/>in memory"]
  end
  db[("SQLite or Postgres")]
  groq["Groq<br/>text"]
  tavily["Tavily<br/>search"]
  img["Hugging Face or Gemini<br/>images"]

  web -- "JSON over HTTPS" --> routes
  routes -- "live events, SSE" --> web
  routes --> jobs
  jobs --> pipe
  pipe -- "progress" --> hub
  hub --> routes
  routes --> db
  pipe --> db
  pipe --> groq
  pipe --> tavily
  pipe --> img
```

- **Frontend** (`frontend/`): a static site built with Vite and React. It holds no secrets. It talks only to the API.
- **Backend** (`backend/`): one FastAPI process. It serves requests and also runs the writing jobs, on a small thread pool.
- **Database**: SQLite by default, Postgres in production. It holds articles, images and usage records. The API keeps nothing it needs on disk otherwise.
- **Providers**: called only from the backend. Gemini also acts as a fallback for text when both `GROQ_API_KEY` and `GOOGLE_API_KEY` are set. In [demo mode](#demo-mode) scripted providers take their place.

### Where things live in the backend

| Path | Responsibility |
|---|---|
| `app/main.py` | Creates the app, wires settings, database, job manager and middleware |
| `app/api/` | HTTP routes. Thin: they validate, call a service and return |
| `app/core/` | Settings, errors, JSON logging, request limits, security headers |
| `app/db/` | Tables, engine setup and every query |
| `app/schemas/` | Pydantic versions of the types in `API.md` |
| `app/services/` | Job manager, event hub, progress recording, quotas, SEO scoring, exports |
| `app/pipeline/graph.py` | The graph |
| `app/pipeline/nodes/` | One module for each step |
| `app/pipeline/providers/` | Groq, Gemini, Hugging Face, Tavily and demo clients behind small protocols |
| `app/pipeline/prompts.py` | Every prompt |
| `app/pipeline/editing.py` | The parts of editing that need no model |

## The writing graph

```mermaid
flowchart TD
  start([Topic]) --> router
  router["router<br/>choose a research mode"] --> research
  research["research<br/>search, then pick sources"] --> orchestrator
  orchestrator["orchestrator<br/>title, audience, sections"] --> w1["worker<br/>section 1"]
  orchestrator --> w2["worker<br/>section 2"]
  orchestrator --> w3["worker<br/>section n"]
  w1 --> merge
  w2 --> merge
  w3 --> merge
  merge["merge<br/>assemble the article"] --> plan_images
  plan_images["plan_images<br/>which sections need one"] --> i1["illustrate<br/>one per image"]
  plan_images -- "none needed" --> place_images
  i1 --> place_images
  place_images["place_images"] --> seo
  seo["seo<br/>metadata and score"] --> done([Article])
```

| Stage in the UI | Nodes | What happens |
|---|---|---|
| Routing | `router` | Picks a mode. `closed_book` is evergreen and needs no search. `hybrid` is evergreen with current examples. `open_book` is news, limited to recent sources |
| Research | `research` | Runs up to 6 queries, removes duplicates, and keeps up to 12 sources. Skipped for `closed_book` |
| Planning | `orchestrator` | Writes the title, tone, audience and a brief for each section |
| Writing | `worker` | One agent for each section. Two run at a time by default |
| Editing | `merge` | Fixes headings, removes unknown links and lists the sources that were cited. No model call |
| Images | `plan_images`, `illustrate`, `place_images` | Chooses up to 3 sections and generates their images, two at a time by default |
| SEO | `seo` | The model suggests metadata. Plain code computes the score |

`worker` and `illustrate` are fanned out with LangGraph's `Send`. `WORKER_CONCURRENCY` caps how many run at once in one article. The default is 2, which suits free provider plans, so the other sections wait their turn.

The code does not trust the model with facts it can check itself:

- The model chooses sources by number and never types a URL. After writing, any link that is not in the evidence list is removed and its text kept.
- Structured replies are validated. An invalid reply is sent back with the reason, up to three attempts.
- The number of sections, the tone and the article type the user chose are enforced after planning.
- The model never sees the finished article to "improve" it, so it cannot drop or rewrite sections on the way out.

## One run, start to finish

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as API
  participant J as Job thread
  participant D as Database
  participant P as Providers

  B->>A: POST /blogs
  A->>D: check limits, insert blog (queued)
  A->>J: submit run
  A-->>B: 202 Blog
  B->>A: GET /blogs/{id}/events
  A->>D: read blog
  A-->>B: snapshot
  J->>P: route, search, plan
  J->>D: save each step
  J-->>B: stage, route, evidence, plan
  par each section, two at a time by default
    J->>P: stream section
    J-->>B: section_delta
    J->>D: save finished section
    J-->>B: section
  end
  J->>P: images, SEO
  J->>D: save, status completed
  J-->>B: done
```

Events from the job thread reach the browser through the event hub and the open stream.

Closing the browser does not stop a run. The page can be reopened at any time and picks up where the run is.

## Live events

Progress is sent as server-sent events, read with `fetch` because `EventSource` cannot send the workspace header.

Every connection starts with a `snapshot` of the whole blog. Live events follow. A client that reconnects needs no history and no replay, only the new snapshot.

This is correct because every change to a run goes through one lock. While holding it, the code saves the change, then publishes it. A new subscriber takes its snapshot and joins the list under the same lock. An event is therefore either in the snapshot or delivered after it, never both and never neither.

Text is the exception. Tokens are published about ten times a second for each section but saved only when the section is finished. Unsaved text is kept in memory and added to snapshots.

A subscriber that falls more than 2,000 events behind is disconnected. It reconnects and gets a fresh snapshot. The server sends a comment every 15 seconds so proxies keep the connection open, and the browser treats 45 seconds of silence as a dead connection.

## Data model

```mermaid
erDiagram
  blogs ||--o{ images : has
  blogs {
    string id PK
    string workspace_id
    string run_id
    string status
    datetime heartbeat_at
    string stage
    string title
    string topic
    json input
    json stages
    json evidence
    json plan
    json sections
    json images
    text markdown
    json seo
    json error
    datetime created_at
  }
  images {
    string id PK
    string blog_id FK
    string mime
    blob data
    datetime created_at
  }
  usage_events {
    int id PK
    string kind
    string workspace_id
    string ip_hash
    datetime created_at
  }
```

The diagram leaves out the summary columns on `blogs`, such as `word_count`, `seo_score` and `excerpt`. They let the library list articles without loading their text.

- `run_id` changes each time a blog starts or restarts. A write is accepted only if it carries the current `run_id` and the blog is still active, so a late write from a cancelled run is dropped.
- `heartbeat_at` is renewed every 10 seconds by the process that owns the run. A run that has not been renewed for 60 seconds has lost its owner.
- `usage_events` has one row for each generation and each rewrite. It is separate from `blogs` so that deleting an article does not give back quota.
- There are no users. See [SECURITY.md](SECURITY.md) for what a workspace id does and does not protect.

At startup, missing tables are created and missing columns are added if they are nullable or have a server default. Any other change to an existing column needs a migration tool, and there is none yet.

## When something fails

| Failure | What happens |
|---|---|
| A provider times out, drops the connection or returns a 5xx | Retried with growing delays, up to `PROVIDER_MAX_ATTEMPTS` |
| A text model's per-minute limit is reached | The last available model waits up to 10 minutes per call, and the wait does not count as an attempt. On a free plan a run can pause for minutes and then continue |
| A provider asks us to wait | We wait as long as it asks, up to 75 seconds. A longer wait means a spent daily quota, so the run fails at once |
| Groq keeps failing and a Google key is set | Gemini takes over for that call |
| Some searches fail | The article continues and its research note says coverage may be incomplete |
| All searches fail, or find nothing | The article is written without sources and says so |
| A section breaks off mid-stream | That section restarts. The browser clears the partial text |
| Planning images, one image, or SEO suggestions fail | The article completes without them. SEO metadata is computed from the text |
| Planning or a section fails for good | The blog is `failed` with a readable reason. Finished sections are kept, and it can be retried |
| A run exceeds `RUN_TIMEOUT_SECONDS` | It fails with the code `timeout` |
| The process is shut down | It marks its own unfinished runs as `failed`, with the code `interrupted` |
| The process crashes | Its heartbeats stop. The next process to start, or one already running, marks those runs as `failed` in the same way after about a minute |
| The user cancels | Readers see it at once. The job stops at its next token or step |

A retry starts again from the beginning. It does not resume from the last finished section.

## Demo mode

With `DEMO_MODE=true`, or with `auto` and no `GROQ_API_KEY`, the same graph runs with scripted text, search and image providers. Nothing else changes: the database, events, limits and exports are the real ones. This lets someone try the product without keys, and lets tests cover the whole path without a network.

Demo articles are marked `demo: true`, the UI labels them, and their sources point to `example.com`.

## Decisions and trade-offs

**Jobs run inside the API process.** No queue, broker or second service is needed, so the project deploys as one container on a free plan. The costs are that a restart interrupts runs and that only one instance should run.

**Images are stored in the database.** Free hosts erase their disks, and a database row disappears with its blog. The cost is database size. Images are re-encoded to keep them small. Object storage is the better choice at volume.

**Server-sent events, not WebSockets.** Data flows one way. SSE is plain HTTP, passes through proxies and needs no connection protocol of its own. Cancelling is a normal request.

**Snapshot first, not replay.** A replay buffer would need to be sized, stored and expired. A snapshot is always right, and costs one larger message for each connection.

**No accounts.** A visitor can write an article immediately. The cost is that losing the browser's storage means losing access, and that anyone with the id has full access.

**SEO score computed by code.** The same article always gets the same score, and it can be recomputed on every edit for free. It measures form, such as lengths, headings and keyword use. It says nothing about whether an article will rank.

**SQLite locally, Postgres in production.** A new developer needs no database server. SQL that differs between the two, such as date grouping, is done in Python.

## Scaling

The limit is one process. `MAX_CONCURRENT_JOBS` runs are written at once, 2 by default, and the rest wait in a queue. For most installations the providers' rate limits are reached first.

To grow inside one process, raise `MAX_CONCURRENT_JOBS` and `WORKER_CONCURRENCY` along with your provider limits. Jobs mostly wait on the network, so CPU is rarely the problem.

Two instances overlap for a minute or so during each deploy, and that is safe. Each renews and ends only its own runs. A browser that reaches the instance without the run sees no live progress, but still learns the result. Stop works from either one.

Running several instances all the time would work poorly:

- Live progress reaches only browsers connected to the instance that owns the run.
- Limits are checked under a lock inside one process, so simultaneous requests to two instances could both pass.
- The per-minute request limit is counted separately in each.

To move past one process:

1. Move jobs to a queue with separate workers, such as Redis with Arq or Celery.
2. Publish events through Redis pub/sub, and keep unsaved text there so that any instance can build a snapshot.
3. Keep the per-minute request limiter in Redis, and check the daily limits under a database lock.
4. Move images to object storage behind a CDN.
5. Add Alembic, so that schema changes do not depend on which instance starts first.

Run ownership needs no change. The heartbeat already works across processes.

The API contract does not need to change for any of this.
