# Configuration

All settings are environment variables. For local work put them in `backend/.env` and `frontend/.env`. Each folder has an `.env.example` to copy. `.env` files are ignored by Git.

Real environment variables win over `backend/.env`. An empty value counts as not set. Restart the backend after a change. The settings are defined in `backend/app/core/config.py`.

Nothing is required. With no settings at all the backend runs in demo mode on SQLite.

## Backend

### Providers

| Variable | Default | What it does |
|---|---|---|
| `DEMO_MODE` | `auto` | `auto` uses demo mode when `GROQ_API_KEY` is empty. `true` forces it. `false` needs a Groq or Google key and refuses to start without one |
| `GROQ_API_KEY` | | Writes the articles. [Get a key](https://console.groq.com/keys) |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Any Groq chat model. Models without strict JSON output work but may need more attempts |
| `TAVILY_API_KEY` | | Web research. Without it, articles are written without live sources. [Get a key](https://app.tavily.com) |
| `HUGGINGFACE_API_KEY` | | Images with FLUX. The token needs permission to call Inference Providers, and the account needs credits. The default model is gated, so you may have to accept its terms first. [Get a token](https://huggingface.co/settings/tokens) |
| `GOOGLE_API_KEY` | | Images with Gemini, and a fallback for text when Groq fails. The default image model needs billing enabled. [Get a key](https://aistudio.google.com/apikey) |
| `IMAGE_PROVIDER` | `auto` | `auto` prefers Hugging Face, then Gemini. Or `huggingface`, `gemini`, `none` |
| `MAX_IMAGES_PER_BLOG` | `3` | 0 to 3 |
| `HF_IMAGE_MODEL` | `black-forest-labs/FLUX.1-schnell` | A text-to-image model. Accept the terms of the default one on [its page](https://huggingface.co/black-forest-labs/FLUX.1-schnell) while signed in to the account that owns the token |
| `HF_INFERENCE_PROVIDER` | `auto` | Which company behind Hugging Face runs the model |
| `GROQ_FALLBACK_MODEL` | `openai/gpt-oss-20b` | Second Groq model, used when the first fails or reaches a limit. Groq counts limits per model. Empty turns it off |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Fallback text model |
| `GEMINI_IMAGE_MODEL` | `gemini-3.1-flash-lite-image` | Has no free tier |
| `PROVIDER_TIMEOUT_SECONDS` | `60` | For one call. Searches use at most 30 |
| `PROVIDER_MAX_ATTEMPTS` | `4` | 1 to 10. Images and searches use at most 3. Waiting out a text model's rate limit does not count |
| `DEMO_DELAY` | `0.04` | Seconds between chunks of demo text. `0` is instant, which suits tests |

To write with Gemini alone, set `GOOGLE_API_KEY` and `DEMO_MODE=false`. In `auto`, only a Groq key turns demo mode off.

### Database

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | SQLite at `backend/data/blogforge.db` | `sqlite:///...`, `postgres://...` or `postgresql://...` |

### Jobs

| Variable | Default | What it does |
|---|---|---|
| `MAX_CONCURRENT_JOBS` | `2` | Articles written at the same time, 1 to 32 |
| `WORKER_CONCURRENCY` | `2` | Sections or images in progress at once within one article, 1 to 9. Raising it needs higher provider rate limits |
| `MAX_QUEUED_JOBS` | `20` | Articles that may wait. After that new requests get a 429 |
| `RUN_TIMEOUT_SECONDS` | `1200` | A longer run is stopped and marked as failed |
| `HEARTBEAT_SECONDS` | `10` | How often a process confirms that it is still writing its articles |
| `ORPHAN_AFTER_SECONDS` | `60` | An article without a confirmation for this long is marked as interrupted. At least three times `HEARTBEAT_SECONDS` |

### Limits

"A day" means the last 24 hours. These numbers are your protection against a stranger spending your credits. See [SECURITY.md](SECURITY.md#spending).

| Variable | Default | What it does |
|---|---|---|
| `MAX_ACTIVE_PER_WORKSPACE` | `2` | Unfinished articles in one workspace |
| `BLOGS_PER_DAY` | `10` | Articles a day for one workspace. Retries count |
| `BLOGS_PER_DAY_PER_IP` | `20` | Articles a day for one network address |
| `BLOGS_PER_DAY_GLOBAL` | `100` | Articles a day for the whole installation. Lower it to fit your provider plan. Groq's free plan covers [about 8](DEPLOYMENT.md#before-you-start-free-plan-limits) |
| `REFINES_PER_MINUTE_PER_IP` | `6` | Section rewrites |
| `REFINES_PER_DAY_PER_IP` | `60` | |
| `REFINES_PER_DAY_GLOBAL` | `300` | |
| `REQUESTS_PER_MINUTE_PER_IP` | `240` | All requests except health checks and images |
| `MAX_REQUEST_BYTES` | `1000000` | Largest request body |

The limits also apply in demo mode.

### HTTP

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8000` | Read by the Docker image. Most hosts set it for you |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Web addresses allowed to call the API, separated by commas |
| `CORS_ORIGIN_REGEX` | | A pattern for more addresses, such as preview deployments. It must match the whole address |
| `PUBLIC_BASE_URL` | `RENDER_EXTERNAL_URL`, then the request's address | The API's own address, used for image links in Markdown exports |
| `TRUSTED_PROXY_HOPS` | `0` | How many proxies you run in front of the API. Used to find the visitor's address in `X-Forwarded-For` |
| `CLIENT_IP_HEADER` | | A header your host sets with the visitor's address, such as `CF-Connecting-IP`. Tried before `X-Forwarded-For` |
| `IP_HASH_SALT` | `blogforge` | Mixed into stored address hashes. Set a random value in production |
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING` or `ERROR` |

Set `TRUSTED_PROXY_HOPS` and `CLIENT_IP_HEADER` only to match your real setup. If the API can be reached without passing the proxy, a caller can put any address in these headers and avoid the limits. If you are behind a proxy and set neither, all visitors share one limit.

## Frontend

| Variable | Default | What it does |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000` | The API's origin, without `/api/v1` |

Vite copies this into the JavaScript when it builds. Changing it needs a new build, and everyone can read it.

## Docker Compose

Provider keys come from `backend/.env` if the file exists. `docker-compose.yml` sets `DATABASE_URL`, `CORS_ORIGINS` and `PORT` itself. These go in the shell or in a `.env` file at the repository root:

| Variable | Default | What it does |
|---|---|---|
| `API_PORT` | `8000` | Port on your machine for the API |
| `WEB_PORT` | `8080` | Port on your machine for the web app |
| `POSTGRES_PASSWORD` | `blogforge` | Applied when the database volume is first created. Use letters and digits, because it becomes part of a URL |

Changing `API_PORT` needs `docker compose up --build`, because the web app has the address built in.
