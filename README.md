# BlogForge

BlogForge turns a topic into a researched, illustrated article. Several agents plan it, search for sources, write the sections in parallel, add images and check the result, and you watch it happen live. You then edit, refine and export the draft.

It is a FastAPI and LangGraph backend with a React frontend. The two are separate apps and are deployed separately.

**Live:** <https://blogforge-eta.vercel.app>. The API runs on a free plan and sleeps when idle, so the first visit can take about a minute. The site writes a limited number of articles a day and has images turned off.

![The landing page, with a box to enter a topic](frontend/docs/screenshots/landing.png)

## What it does

- **Decides whether to search.** Evergreen topics are written directly. Current ones are researched on the web first, and the reason is shown.
- **Writes sections in parallel.** Each section has its own agent, and two work at a time by default. `WORKER_CONCURRENCY` raises that. The page streams the text as it arrives.
- **Cites only what it found.** Links that did not come from research are removed.
- **Adds images.** Up to three, where they help, with captions and alt text.
- **Checks the article.** An SEO score and a readability score from fixed rules, with a list of what to fix. They update when you edit.
- **Lets you steer.** Length, tone, reader, article type, language, date and whether to research.
- **Edits and refines.** A Markdown editor with preview, and rewriting of one section with both versions side by side.
- **Exports.** Markdown, HTML, Word, a ZIP with images, PDF through the print dialog, or the clipboard.
- **Survives a closed tab.** The run continues on the server. Reopen the page and it picks up where it is.
- **Works without keys.** Demo mode runs the same pipeline with sample text, sources and images.

| Watching a run | The finished article |
|---|---|
| ![Sections being written at the same time](frontend/docs/screenshots/casting.png) | ![A finished article with its sources and score](frontend/docs/screenshots/article.png) |

![The library of saved articles](frontend/docs/screenshots/library.png)

## Quick start

No API keys are needed. The app starts in demo mode.

**With Docker**

```bash
git clone https://github.com/Harsh28-raj/BlogForge.git
cd BlogForge
docker compose up --build
```

Open <http://localhost:8080>.

**On Windows, without Docker.** You need Python 3.12 and Node.js 24.15 or newer.

```powershell
git clone https://github.com/Harsh28-raj/BlogForge.git
cd BlogForge
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

Open <http://localhost:5173>. The first run installs everything, which takes a few minutes.

**On macOS or Linux, without Docker**

```bash
make setup
make dev
```

### Write real articles

Add keys to `backend/.env`. Copy it from `backend/.env.example` if it does not exist yet. Then restart.

```env
# Writing. This turns demo mode off.
GROQ_API_KEY=your_key
# Web research
TAVILY_API_KEY=your_key
# Images. Or set GOOGLE_API_KEY to use Gemini.
HUGGINGFACE_API_KEY=your_key
```

Only the Groq key is needed for real text. Without a Tavily key there is no research, and without an image key there are no images. Groq and Tavily have free plans. Image generation does not: see [what the free plans allow](docs/DEPLOYMENT.md#before-you-start-free-plan-limits).

## How it works

```mermaid
flowchart LR
  user[Browser] -- "topic" --> api[FastAPI]
  api -- "live progress" --> user
  api --> router[Router]
  router --> research[Research]
  research --> plan[Planner]
  plan --> s1[Section agent]
  plan --> s2[Section agent]
  plan --> s3[Section agent]
  s1 --> edit[Editor]
  s2 --> edit
  s3 --> edit
  edit --> images[Images]
  images --> seo[SEO check]
  seo --> db[("SQLite or Postgres")]
```

The backend saves each step to the database and then sends it to the browser as a server-sent event. A browser that reconnects gets a full snapshot first, so it is never out of date. [ARCHITECTURE.md](docs/ARCHITECTURE.md) has the details and the trade-offs.

| Part | Built with |
|---|---|
| Backend | Python 3.12, FastAPI, LangGraph, SQLAlchemy, SQLite or Postgres |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, Motion |
| Models and search | Groq, Tavily, Hugging Face (FLUX) or Gemini |
| Tests | pytest, Vitest, Playwright |

## Repository

```text
backend/            FastAPI service and the writing pipeline
frontend/           React web app
docs/               Guides, API contract and design brief
legacy/streamlit/   The earlier single-file version
scripts/dev.ps1     Set up and start both apps on Windows
Makefile            The same on macOS and Linux
docker-compose.yml  Both apps with Postgres
render.yaml         Render blueprint for the backend
.github/            CI, Dependabot and issue templates
```

## Deploy

The backend goes on Render with `render.yaml`. The frontend goes on Vercel with `frontend` as its root directory. Set `VITE_API_BASE_URL` on Vercel to the backend's address, and `CORS_ORIGINS` on Render to the frontend's.

On Render's free plan the backend sleeps after 15 minutes without traffic, and the free database expires after 30 days. [DEPLOYMENT.md](docs/DEPLOYMENT.md) has every step, the limits, and the alternatives.

Run only one instance of the backend. Articles are written inside its process.

## Documentation

| Guide | Read it to |
|---|---|
| [Deployment](docs/DEPLOYMENT.md) | Put both apps online |
| [Configuration](docs/CONFIGURATION.md) | Look up an environment variable |
| [Development](docs/DEVELOPMENT.md) | Set up, test, and add a provider or stage |
| [Architecture](docs/ARCHITECTURE.md) | Understand how it works and why |
| [API](docs/API.md) | Call the backend or change the contract |
| [Design](docs/DESIGN.md) | Work on the interface |
| [Security](docs/SECURITY.md) | See what is protected and what is not |
| [Troubleshooting](docs/TROUBLESHOOTING.md) | Fix a problem |
| [Contributing](CONTRIBUTING.md) | Send a change |
| [Changelog](CHANGELOG.md) | See what changed |

## Limits to know about

- There are no user accounts. Your articles belong to an id stored in your browser. Copy it from Settings if you want to keep them. See [Security](docs/SECURITY.md).
- Articles are drafts. Models make mistakes even with sources. Check the facts before you publish.
- The SEO score measures form, such as length, headings and keyword use. It does not predict ranking.

## Earlier version

BlogForge began as a single Streamlit app. That version has a page at <https://blogforge-ai18.streamlit.app/>, and its code is in [`legacy/streamlit/`](legacy/streamlit/README.md). It depends on a Groq model that has since been shut down, so it probably no longer writes articles. It also lacks most of the features above.

## Author

Harsh Raj, [github.com/Harsh28-raj](https://github.com/Harsh28-raj)
