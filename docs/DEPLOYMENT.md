# Deployment

BlogForge is two deployments that find each other through two settings:

| Part | Recommended host | Needs to know |
|---|---|---|
| `backend/` (API and database) | Render, from `render.yaml` | The frontend's address, in `CORS_ORIGINS` |
| `frontend/` (static site) | Vercel | The backend's address, in `VITE_API_BASE_URL` |

Each needs the other's address, so deploy the backend first, then the frontend, then go back and set `CORS_ORIGINS`.

You need the repository on GitHub, a [Render](https://render.com) account and a [Vercel](https://vercel.com) account. API keys are optional. Without them the site runs in demo mode with sample articles.

## Before you start: free plan limits

Checked in December 2026 against each provider's own pages. Check again before you depend on them.

**Render** ([free plan](https://render.com/docs/free))

- The API **sleeps after 15 minutes** without traffic. The next visitor waits about a minute.
- The free database **expires 30 days after it is created**. You then have 14 days to upgrade before Render deletes it and every article in it. It holds 1 GB and has no backups. A workspace can have one free database.
- 750 instance hours a month for the whole workspace. That is enough for one service running all month.
- Render may restart a free service at any time. A restart ends any article being written. The article is marked as failed, at once or within about a minute, and can be retried.

To keep data longer than a month without paying, use an outside database. See [Use another Postgres](#use-another-postgres).

**API keys**

| Provider | Used for | Free allowance |
|---|---|---|
| [Groq](https://console.groq.com/docs/rate-limits) | Writing | For the default model, `openai/gpt-oss-120b`: 10 requests and 8,000 tokens a minute, 100 requests and 200,000 tokens a day |
| [Tavily](https://docs.tavily.com/documentation/api-credits) | Research | 1,000 credits a month |
| [Hugging Face](https://huggingface.co/docs/inference-providers/pricing) | Images | None. Buy credits or subscribe to PRO |
| [Gemini](https://aistudio.google.com/docs/pricing) | Images, and fallback text | Text has a free tier. The default image model has none and costs about $0.034 an image |

An article takes roughly one request for each section, plus several for planning and editing. In our first live test, four short to medium articles used up the 100 daily requests of the main model, because requests refused by the per-minute limit seem to count too. Groq counts limits per model, so the fallback model (`GROQ_FALLBACK_MODEL`) roughly doubles that. Plan for about 8 articles a day, fewer if other apps share the account. Long articles run slowly on it, because the pipeline waits when it reaches the per-minute limit.

BlogForge allows 100 articles a day by default, far more than that plan. Set `BLOGS_PER_DAY_GLOBAL` to what your plan can carry, such as `8`. Visitors then get a clear message about the limit instead of an article that fails halfway.

## 1. Deploy the backend on Render

1. Push the repository to GitHub. `render.yaml` must be on the branch you deploy.
2. In the Render dashboard choose **New**, then **Blueprint**, and select the repository.
3. Render reads `render.yaml` and lists a web service, `blogforge-api`, and a database, `blogforge-db`. It asks for these values:

   | Variable | Value |
   |---|---|
   | `GROQ_API_KEY` | Your key, or empty for demo mode |
   | `TAVILY_API_KEY` | Your key, or empty for no research |
   | `HUGGINGFACE_API_KEY` | Your key, or empty |
   | `CORS_ORIGINS` | `http://localhost:5173` for now. You change it in step 3 |

4. Apply the blueprint and wait for the first build.
5. Copy the service's address, such as `https://blogforge-api.onrender.com`. Render adds a suffix if the name is taken.
6. Open `https://YOUR-API.onrender.com/api/v1/health`. You should see `"status":"ok"`.

Render asks for those values only once, when the blueprint is created. Change them later under the service's **Environment** page. To use Gemini for images, add `GOOGLE_API_KEY` there. On Groq's free plan, add `BLOGS_PER_DAY_GLOBAL` too.

`render.yaml` also sets `CLIENT_IP_HEADER=CF-Connecting-IP`. Traffic reaches Render through Cloudflare, so without it the API sees every visitor as one address and they share one limit.

## 2. Deploy the frontend on Vercel

1. In Vercel choose to add a new project and import the same repository.
2. Next to **Root Directory** choose **Edit** and select `frontend`. This is the step people miss. Vercel then reads `frontend/vercel.json`, which sets the build and the page routing.
3. Under **Environment Variables** add:

   | Name | Value |
   |---|---|
   | `VITE_API_BASE_URL` | `https://YOUR-API.onrender.com` |

   Give only the origin: no `/api/v1` and no trailing slash. It must be `https`.
4. Deploy, then copy the production address, such as `https://blogforge.vercel.app`.

The value is written into the JavaScript during the build. If you change it, redeploy. It is public, so never put a secret in a `VITE_` variable.

## 3. Connect them

1. In Render open `blogforge-api`, then **Environment**.
2. Set `CORS_ORIGINS` to the Vercel address: `https://blogforge.vercel.app`. No trailing slash. Separate several with commas.
3. Save and let the service redeploy.

Vercel gives every pull request its own preview address. To let previews use the API, also set `CORS_ORIGIN_REGEX`, replacing both names with yours:

```text
https://blogforge-[a-z0-9-]+-your-team\.vercel\.app
```

Keep your team name in the pattern. `https://.*\.vercel\.app` would admit every site on Vercel.

## 4. Check it

```bash
API=https://YOUR-API.onrender.com
WEB=https://blogforge.vercel.app

# The service and its database
curl -s $API/api/v1/health

# demo_mode is false once a Groq key is set
curl -s $API/api/v1/config

# The browser will be allowed in: expect an access-control-allow-origin line with your address
curl -s -D - -o /dev/null -H "Origin: $WEB" $API/api/v1/config | grep -i access-control-allow-origin
```

In PowerShell use `curl.exe` in place of `curl` and `Select-String` in place of `grep`.

Then open the site and write a short article. Watch the sections fill in as they are written, reload the page during the run, and check that it carries on. Export the result. Open a page other than the home page directly to confirm that routing works.

If something is wrong, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

## Keep it running

- **One instance only.** Articles are written inside the API process. Do not raise the instance count or the number of Uvicorn workers. [ARCHITECTURE.md](ARCHITECTURE.md#scaling) explains why and what would have to change.
- **Deploys can interrupt runs.** Render starts the new instance, sends it the traffic, and stops the old one about a minute later. An article that the old one finishes in that time is kept. One that it does not is marked as failed and can be retried. During the overlap its live progress may pause, although the result still arrives. Deploy when it is quiet.
- **Set provider spending limits.** The built-in daily caps count articles, not money. Set a budget in each provider's console as well. See [SECURITY.md](SECURITY.md#spending).
- **Back up.** Take a dump before the free database expires. Copy its external URL from Render and first add your address to the database's allowed IPs, because the blueprint blocks outside connections:

  ```bash
  pg_dump --no-owner --format=custom "EXTERNAL_DATABASE_URL" --file=blogforge.dump
  pg_restore --no-owner --dbname="NEW_DATABASE_URL" blogforge.dump
  ```

- **Upgrading.** Missing tables and new optional columns are added at startup. There is no migration tool for other changes, so read [CHANGELOG.md](../CHANGELOG.md) before upgrading a database you care about.

## Alternatives

### Use another Postgres

Any Postgres works. [Neon](https://neon.com/docs/introduction/plans) has a free plan with 1 GB a project and no published expiry. Its compute sleeps after 5 minutes, which adds a short delay to the first request.

1. Create a database and copy its connection string.
2. In `render.yaml` remove the `databases:` section and replace the `fromDatabase` entry for `DATABASE_URL` with `sync: false`, then paste the string when Render asks.

`postgres://` and `postgresql://` addresses both work.

### Docker on your own server

`docker-compose.yml` runs both apps with Postgres. It is set up for one machine and publishes ports on `127.0.0.1` only. For a public server:

1. Put a reverse proxy with HTTPS, such as Caddy, in front of ports 8000 and 8080.
2. Set `CORS_ORIGINS` to the site's address and the `VITE_API_BASE_URL` build argument to the API's address. Both are in `docker-compose.yml`.
3. Set `TRUSTED_PROXY_HOPS=1` so limits apply to the visitor and not to the proxy.
4. Set `POSTGRES_PASSWORD` before the first start. Changing it later does not change the existing database.
5. Turn off response buffering for `/api/v1/blogs/*/events`. Buffering hides live progress until the end. Caddy does not buffer event streams. For nginx use `proxy_buffering off` and a `proxy_read_timeout` above 15 seconds.

The images also run on their own:

```bash
docker build -t blogforge-api ./backend
docker run -p 8000:8000 --env-file backend/.env blogforge-api

docker build -t blogforge-web --build-arg VITE_API_BASE_URL=https://api.example.com ./frontend
docker run -p 8080:8080 blogforge-web
```

Without `DATABASE_URL` the first one writes SQLite inside the container, and removing the container loses it.

### Railway for the backend

1. Create a project from the repository and set the service's **Root Directory** to `/backend`. Railway finds the Dockerfile there.
2. Add a Postgres service and set `DATABASE_URL` on the API to `${{Postgres.DATABASE_URL}}`.
3. Add your keys and `CORS_ORIGINS`. Keep the replica count at 1.
4. After the first deploy, generate a domain under **Networking**. Set `PUBLIC_BASE_URL` to it.
5. Leave the Serverless option off. It puts idle services to sleep, and a sleeping service cannot finish an article.

### Netlify for the frontend

Import the repository and set the base directory to `frontend`, the build command to `npm run build`, and the publish directory to `frontend/dist`. Add `VITE_API_BASE_URL`.

Netlify does not read `vercel.json`, so add `frontend/public/_redirects` with this line, or every page except the home page returns 404 when opened directly:

```text
/*  /index.html  200
```

The security headers in `vercel.json` also need copying into a `_headers` file.
