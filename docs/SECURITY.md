# Security

BlogForge has no accounts. That is a deliberate choice for a public tool that anyone can try, and it has limits you should know before you deploy it.

## Workspace ids

The browser creates a random UUID v4, keeps it in `localStorage`, and sends it in the `X-Workspace-Id` header. Every query for articles is filtered by it.

Treat it like the link to an unlisted document:

- Anyone who has the id can read, change and delete everything in that workspace.
- It cannot be guessed. A version 4 UUID has 122 random bits.
- It cannot be revoked. If it leaks, start a new workspace, copy across what you need, and delete the old articles.
- Clearing browser data loses it, and there is no recovery. Copy the id from the settings page to use the same workspace on another device.
- It is stored in the database as plain text. Anyone who can read the database has every id.
- Server logs do not include it.

**Images are public.** `/api/v1/images/{id}` needs no workspace id, because image tags cannot send headers. Anyone who has an image's address can open it until its article is deleted. Browsers and proxies may keep a copy after that.

Do not put confidential material in BlogForge. If you need private data or several people with different rights, add real authentication in front of or inside the API first.

## Spending

Each article costs money or quota at Groq, Tavily and the image provider. A public API with your keys behind it can be made to spend them. Workspace ids are free to create, so a limit on workspaces alone stops nobody. There are three layers:

| Limit | Default | Stops |
|---|---|---|
| Per workspace | 10 articles a day, 2 at a time | One person overdoing it |
| Per network address | 20 articles, 60 rewrites a day | One person creating workspaces |
| Whole installation | 100 articles, 300 rewrites a day | Everyone together. This is your real ceiling |

They are stored in the database, so a restart does not reset them, and deleting an article does not give quota back. A retry counts as a new article.

What this leaves open:

- The caps count articles, not money. A long article costs more than a short one. **Also set a spending limit with each provider.**
- Someone with many addresses can use up the global cap and block everyone else for a day.
- The per-address limits need the right proxy settings. See `CLIENT_IP_HEADER` in [CONFIGURATION.md](CONFIGURATION.md#http).

To shut off spending at once, set `DEMO_MODE=true` and restart.

## Threats considered

| Threat | What is done | What remains |
|---|---|---|
| Reading another workspace | Lookups require the workspace id. A wrong one gives 404, the same as an article that does not exist | A leaked id gives full access |
| Script in an article | The web app does not run HTML found in Markdown. HTML exports are sanitised. Both send a content security policy | |
| A web page instructing the model (prompt injection) | Models have no tools and see no secrets. Links that did not come from research are removed. The model picks sources by number | A page can still influence what the text says. Read before publishing |
| Tricking the server into fetching an address | The server only calls the configured providers. Exports read images from the database and fetch nothing | |
| Leaking keys | Keys stay in the backend, are removed from log lines, and `/config` reports only what is available. Provider errors are replaced with plain messages | Provider error details are logged, so protect the logs |
| Harmful image files | Images are decoded and encoded again before they are stored, and served with a restrictive policy | |
| Large or frequent requests | Body size limit, request limit, a bounded queue and a limit on open streams for each article | No protection from a distributed flood. Use the host's |
| Other sites calling the API | CORS allows only the addresses you list | CORS restricts browsers, not scripts |

## Data and privacy

- Topics, article text and search queries go to the providers you configure. Their terms apply.
- Network addresses are stored only as salted hashes, for counting, and are removed after two days when the next paid action happens. Set `IP_HASH_SALT` to a random value. With the default salt the hashes are easy to reverse.
- There is no analytics or tracking.
- Articles stay until someone deletes them. Nothing expires on its own.

## Before going public

- [ ] `CORS_ORIGINS` lists only your site
- [ ] `CORS_ORIGIN_REGEX`, if used, includes your own team or project name
- [ ] The proxy settings match your host
- [ ] `IP_HASH_SALT` is random. `render.yaml` does this for you
- [ ] The global daily caps are numbers you can afford
- [ ] Each provider has a spending limit
- [ ] The database does not accept connections from the internet

## Report a problem

Use [GitHub's private reporting form](https://github.com/Harsh28-raj/BlogForge/security/advisories/new). Do not open a public issue. Say what an attacker could do and how to reproduce it.

Private reporting has to be switched on in the repository's settings under **Code security**. If the form is not available, open an issue that asks for a private contact and leaves out the details.
