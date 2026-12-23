# BlogForge API

The contract between `backend/` and `frontend/`. Change it here first, then in both apps.

- Base path: `/api/v1`. JSON uses `snake_case`. Timestamps are ISO 8601 UTC with a `Z` suffix.
- **Workspace header:** every `/blogs*` and `/stats` request needs `X-Workspace-Id: <uuid v4>`. The browser creates one and keeps it in localStorage. It scopes all data and acts as an unguessable bearer value, not as user authentication. Missing or malformed: `400 invalid_workspace`. Another workspace's blog: `404 not_found`.
- **Errors** always look like `{"error": {"code": "string", "message": "readable sentence", "fields": {"topic": "..."} | null}}`.
  Codes: `invalid_workspace` 400, `validation_error` 422, `not_found` 404, `conflict` 409, `rate_limited` 429 (with `Retry-After`), `too_many_active` 429 (the workspace already has its maximum of running blogs), `provider_error` 502, `internal_error` 500.

## Endpoints

| Method | Path | Purpose | Success |
|---|---|---|---|
| GET | `/health` | Liveness and database check | 200 `{status:"ok", version}`; 503 when the database is down |
| GET | `/config` | Capabilities, no secrets | 200 `Config` |
| POST | `/blogs` | Start a generation | 202 `Blog` |
| GET | `/blogs?q=&status=&favorite=&limit=20&offset=0` | List, newest first | 200 `{items: BlogSummary[], total, limit, offset}` |
| GET | `/blogs/{id}` | Full snapshot, also valid mid-run | 200 `Blog` |
| PATCH | `/blogs/{id}` | Edit `{title?, markdown?, favorite?, text_version?}` | 200 `Blog`; `markdown`/`title` during a run gives 409. See Text versions |
| DELETE | `/blogs/{id}` | Delete, cancelling first if running | 204 |
| GET | `/blogs/{id}/events` | Live progress (SSE) | 200 `text/event-stream` |
| POST | `/blogs/{id}/cancel` | Stop a run | 202 `Blog`; 409 if not running |
| POST | `/blogs/{id}/retry` | Rerun a failed or cancelled blog with the same input | 202 `Blog`; 409 otherwise |
| POST | `/blogs/{id}/refine` | Rewrite one section: `{heading, instruction, section_index?}` | 200 `{markdown}` replacement section, **not saved**; the client applies it and PATCHes |
| GET | `/blogs/{id}/export?format=md\|html\|docx\|zip` | Download | 200 file with `Content-Disposition` |
| GET | `/images/{image_id}` | Image bytes, public by unguessable id, immutable cache | 200 image |
| GET | `/stats?utc_offset=0` | Workspace totals. `utc_offset` is minutes east of UTC (-840 to 840) and sets where each day starts | 200 `Stats` |

PDF export is the browser's print dialog with a print stylesheet.

## Types

```ts
type Status = "queued" | "running" | "completed" | "failed" | "cancelled";
type Stage = "routing" | "research" | "planning" | "writing" | "editing" | "images" | "seo";
type StageState = "pending" | "active" | "done" | "skipped";
type Mode = "closed_book" | "hybrid" | "open_book";

interface CreateBlog {
  topic: string;                 // 3-500 characters after trimming
  as_of?: string;                // YYYY-MM-DD, default today
  tone?: "auto" | "professional" | "conversational" | "technical" | "persuasive" | "witty";       // auto
  audience?: string;             // up to 120 characters, "" = auto
  length?: "short" | "medium" | "long";                                                          // medium: 3-4 / 5-7 / 7-9 sections
  blog_kind?: "auto" | "explainer" | "tutorial" | "news_roundup" | "comparison" | "system_design"; // auto
  research?: "auto" | "always" | "never";                                                        // auto
  language?: string;             // up to 40 characters, "English"
  include_images?: boolean;      // true
}

interface Task { id: number; title: string; goal: string; bullets: string[]; target_words: number;
  tags: string[]; requires_research: boolean; requires_citations: boolean; requires_code: boolean }
interface Plan { blog_title: string; audience: string; tone: string; blog_kind: string; constraints: string[]; tasks: Task[] }
interface Evidence { title: string; url: string; published_at: string | null; snippet: string | null; source: string | null }
interface Section { task_id: number; title: string; state: "pending" | "writing" | "done"; markdown: string; word_count: number }
interface BlogImage { id: string; url: string; alt: string; caption: string; state: "generating" | "done" | "failed" } // url is relative: /api/v1/images/{id}; "" until done

interface SeoCheck { id: string; label: string; status: "pass" | "warn" | "fail"; detail: string }
interface Seo { score: number; meta_title: string; meta_description: string; slug: string; keywords: string[];
  checks: SeoCheck[]; readability: { flesch: number; label: string } } // score 0-100, deterministic, recomputed on PATCH

interface BlogSummary { id: string; title: string; topic: string; status: Status; stage: Stage | null; favorite: boolean;
  word_count: number; reading_minutes: number; seo_score: number | null; blog_kind: string | null; excerpt: string;
  cover_url: string | null; demo: boolean; created_at: string; updated_at: string }

interface Blog extends BlogSummary {
  input: Required<CreateBlog>; mode: Mode | null; mode_reason: string | null; queries: string[];
  stages: { stage: Stage; state: StageState; started_at: string | null; finished_at: string | null }[]; // always all 7, in order
  evidence: Evidence[]; plan: Plan | null; sections: Section[]; images: BlogImage[];
  text_version: number;          // starts at 1, rises when title or markdown changes, not for favorite
  markdown: string;              // "" until assembled; images as ![alt](/api/v1/images/{id})
  seo: Seo | null; error: { code: string; message: string } | null; duration_ms: number | null }

interface Config { version: string; demo_mode: boolean; research_available: boolean; images_available: boolean;
  model: string; image_provider: "huggingface" | "gemini" | "demo" | null; limits: { max_active_per_workspace: number; blogs_per_day: number } }

interface Stats { total: number; completed: number; words: number; sources: number; avg_seo_score: number | null;
  avg_duration_ms: number | null; by_day: { date: string; count: number; words: number }[] } // last 30 days, zero-filled
```

## Live events

Read with `fetch` streaming, since `EventSource` cannot send the workspace header. Frame: `id: <int>`, `event: <type>`, `data: <json>`. A `: ping` comment is sent every 15 s.

The first event is always `snapshot`, holding a full `Blog`, so a reconnecting client is correct without replay. After that come live events. The stream closes after `done`, `failed` or `cancelled`; if the blog is already finished it sends `snapshot` and closes.

| Event | Data |
|---|---|
| `snapshot` | `Blog` |
| `stage` | `{stage, state}` |
| `route` | `{mode, reason, queries}` |
| `evidence` | `{items: Evidence[]}` |
| `plan` | `{plan, sections: Section[]}` |
| `section_delta` | `{task_id, text}`: append to that section. Sections write in parallel, so events interleave |
| `section` | `Section`: authoritative, replaces accumulated deltas |
| `image` | `BlogImage` |
| `done` | `Blog` |
| `failed` | `{error: {code, message}}` |
| `cancelled` | `{}` |

## Demo mode

With `DEMO_MODE=true`, or `auto` and no `GROQ_API_KEY`, the same graph runs with scripted model, search and image providers. No external calls are made. Blogs carry `demo: true`, the UI must label them as sample output, and evidence URLs use `example.com`.

## Clarifications

- `markdown` starts with a `# Title` line, so clients must not render the title twice. It ends with `## Sources` when sources are cited.
- A `section` event with `state: "writing"` and empty `markdown` marks a start, or a restart after a failed attempt. Clear any streamed text for that section.
- `route` can arrive a second time if research changes the mode.
- After a failure or cancel, `stage` keeps the stage where the run stopped, and that stage's state returns to `pending`.
- A blog's `error.code` can also be `interrupted` (the server stopped mid-run) or `timeout`. Both can be retried.
- An oversized request body returns 422 `validation_error`. Refining a heading that does not exist returns 422 with `fields.heading`.
- Sections are written in parallel up to the server's `WORKER_CONCURRENCY`, 2 by default.

### Listing

`status` accepts any `Status`, plus `active` for queued and running together.

### Text versions

A client that edits text sends the `text_version` it loaded. If the stored version differs, the server saves nothing and returns 409 `conflict` with `fields.text_version`, so a second tab cannot silently erase the first one's work. Leaving it out skips the check. The check and the write are one atomic update.

### Refining a section

`section_index` is the zero-based position among the article's level 2 headings, ignoring `#` lines inside code fences. `heading` is that heading's raw Markdown source without the leading `## `. If the heading at that position differs, the article has changed and the server returns 409 `conflict`. Without `section_index`, the first level 2 heading that matches is used, comparing raw source and then text with inline markup removed.

### Cover

`cover_url` is the first finished image in document order, during a run and after edits.
