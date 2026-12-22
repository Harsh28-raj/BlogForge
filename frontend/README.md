# BlogForge frontend

React 19, TypeScript, Vite and Tailwind CSS 4. It talks to the BlogForge API and deploys on its own as static files.

![The casting view while two sections are being written](docs/screenshots/casting.png)

## Run it

Node `^22.22.2`, `^24.15.0` or `>=26`.

```sh
npm ci
npm run dev:mock   # app on http://localhost:5173 with a built-in mock API, no backend needed
npm run dev        # app only, against the API at VITE_API_BASE_URL
```

The mock fails a run on purpose when the topic contains the word "fail".

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:8000` | Origin of the API, without a path. Read at build time. |

The API must list this site's origin in its `CORS_ORIGINS`.

## Check it

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e   # builds the app and runs it against the mock; first time: npx playwright install chromium
```

`npm run screenshots -- <folder>` photographs every screen, and `node scripts/frames.mjs <folder>` films the animations as contact sheets. Both need `npm run dev:mock`.

## Deploy it

- **Vercel:** set the root directory to `frontend` and add `VITE_API_BASE_URL`. `vercel.json` covers routing and headers.
- **Docker:** `docker build --build-arg VITE_API_BASE_URL=https://api.example.com -t blogforge-web .` The container serves on port 8080 as a non-root user.
- **Anywhere else:** run `npm run build`, serve `dist/`, and send unknown paths to `index.html`.

## Find your way

| Path | What is there |
| --- | --- |
| `src/features` | One folder per screen |
| `src/lib/api` | Typed client and queries for `docs/API.md` |
| `src/lib/run-stream.ts`, `run-state.ts` | The live event stream and the pure reducer behind the casting view |
| `src/lib/motion.ts` | Every duration, easing and spring |
| `src/styles/tokens.css` | Colours for both themes, checked by `contrast.test.ts` |
| `mock` | In-memory API for development and end-to-end tests |
