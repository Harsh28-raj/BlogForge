# Troubleshooting

Start with two addresses on the backend. They answer most questions.

- `/api/v1/health`: is it running, and can it reach its database?
- `/api/v1/config`: is it in demo mode, and are research and images available?

Every response has an `X-Request-Id` header. Search the backend's logs for that value to find what happened.

## The site cannot reach the server

Open the browser's developer tools, choose **Network**, and look at a request to `/api/v1/config`.

| What you see | Cause | Fix |
|---|---|---|
| The address is `localhost` on the deployed site | `VITE_API_BASE_URL` was not set when the site was built | Set it on Vercel, then redeploy |
| The address contains `/api/v1/api/v1` | The variable includes the path | Use only the origin |
| "Blocked by CORS policy" | The site's address is not allowed | Add it to `CORS_ORIGINS`. It must match exactly: `https`, no path, no trailing slash. Preview deployments need `CORS_ORIGIN_REGEX` |
| "Mixed content" or a policy error | An `https` site is calling an `http` API | Use the API's `https` address |
| It waits, then works | The free Render service was asleep | Wait about a minute, or use a paid plan |
| 503 from `/health` | The database is not reachable | See below |

A CORS message can also hide a different problem. While a server is starting or has crashed, the host's own error page has no CORS headers. Check `/health` first.

## Articles

**They all say sample output.** The server is in demo mode. Set `GROQ_API_KEY` on the backend and restart. If `DEMO_MODE` is `true`, remove it.

**No sources.** Check `research_available` in `/config`. If it is `false`, set `TAVILY_API_KEY`. If it is `true`, the topic may have been judged evergreen: choose to always research when you start the article. The research note on the article gives the reason.

**No images.** Check `images_available` in `/config`. If it is `true` and images fail, the logs have the reason. The usual ones are a Hugging Face account without credits, a Hugging Face model whose terms you have not accepted, and a Google project without billing. The article itself still completes.

**"The configured language model is not available."** The model name is wrong or Groq has retired it. Check [Groq's list](https://console.groq.com/docs/models) and set `GROQ_MODEL`.

**It is slow.** The Groq free plan allows 8,000 tokens a minute, and the pipeline waits when it reaches that. Choose a short article, or upgrade the plan. Leave `WORKER_CONCURRENCY` low on a free plan.

**"The language model is over its rate limit."** Usually the daily quota of both Groq models is spent, and the message says how long to wait. Refused requests appear to count towards it too. Groq's console shows when it resets. Lower `BLOGS_PER_DAY_GLOBAL` to stay inside it. Adding `GOOGLE_API_KEY` gives the pipeline another model to fall back on.

**"The server restarted while this blog was being written."** A deploy, a crash or a host restart ended the run. Retry it. If it happens often, look for crashes or a lack of memory in the host's logs.

**"You have reached the limit of 10 blogs in 24 hours."** This is BlogForge's own limit. The error says how long to wait. Change it with the variables under [Limits](CONFIGURATION.md#limits).

**Every visitor hits the limit together.** The server sees one address for everyone. Set `CLIENT_IP_HEADER` or `TRUSTED_PROXY_HOPS`.

**Progress appears all at once at the end.** Something between the browser and the API is buffering the response. Turn buffering off for `/api/v1/blogs/*/events`.

**My library is empty.** The workspace id lives in the browser. A different browser, a private window or a different address for the site each has its own. If you saved the old id, enter it on the settings page.

**It shows "writing" but nothing moves.** If the server crashed, the article is marked as failed about a minute after it stopped. Then you can retry it. During a deploy the live view can also pause while the old instance finishes the article.

## Database

**`/health` returns 503 on Render.** The free database expires 30 days after it was created. Upgrade it within the 14 day grace period, or connect a new one.

**"database is locked" with SQLite.** Another program has the file open for writing. Close database viewers and stop any second copy of the backend.

**Data vanished after a deploy.** The backend was using SQLite on a disk the host erases. Set `DATABASE_URL`.

## Running locally

**PowerShell says running scripts is disabled.** Start it this way:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

**Port 8000 or 5173 is in use.** Find the program:

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen | Select-Object OwningProcess
```

**A Python package fails to install.** Check `backend\.venv\Scripts\python --version`. It should be 3.12. To start over, delete `backend\.venv` and run the script again.

**Docker says it cannot connect to the API.** Start Docker Desktop and wait until it says it is running.

**The web container calls the wrong API address.** The address is built into the image. Run `docker compose up --build`.

**Start again with an empty Docker database.** This deletes every article in it:

```bash
docker compose down --volumes
```
