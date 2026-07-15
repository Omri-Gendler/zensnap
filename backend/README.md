# Arbitrip corrections API

Shared backend that stores teammate edits to AI-polished Zendesk replies, then feeds recent corrections back into the Writing Helper prompt.

## Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | none | Liveness check |
| `GET` | `/corrections?limit=20` | Bearer / `X-Api-Key` | Recent team corrections |
| `POST` | `/corrections` | Bearer / `X-Api-Key` | Save a correction |

### POST body

```json
{
  "originalDraft": "checking now will update soon",
  "aiSuggestion": "I'm checking this now and I'll update you shortly.",
  "humanCorrection": "I'm on it — I'll update you as soon as I have an answer.",
  "language": "english",
  "operatorLabel": "optional"
}
```

`humanCorrection` must differ from `aiSuggestion`.

## Local run

1. Create a Postgres database (local Docker or a free Neon/Render DB).
2. Copy env vars:

```bash
export DATABASE_URL="postgres://..."
export TEAM_API_KEY="dev-shared-secret"
export PORT=10000
```

3. Install and start:

```bash
cd backend
npm install
npm run dev
```

4. Smoke test:

```bash
curl http://localhost:10000/health
curl -X POST http://localhost:10000/corrections \
  -H "Authorization: Bearer dev-shared-secret" \
  -H "Content-Type: application/json" \
  -d '{"originalDraft":"hi","aiSuggestion":"Hello.","humanCorrection":"Hi there."}'
```

## Deploy to Render

### Option A — Blueprint (recommended)

1. Push this repo to GitHub (the `backend/` folder must be included).
2. In Render: **New → Blueprint**.
3. Connect the repo. Render reads `backend/render.yaml`.
4. Create the Blueprint. Render provisions:
   - a free web service (`arbitrip-corrections-api`)
   - a free Postgres DB (`arbitrip-corrections-db`)
   - a generated `TEAM_API_KEY`
5. After deploy, copy:
   - the service URL, e.g. `https://arbitrip-corrections-api.onrender.com`
   - Environment → `TEAM_API_KEY`

### Option B — Manual

1. Create a **PostgreSQL** database on Render.
2. Create a **Web Service**:
   - Root Directory: `backend`
   - Build: `npm install`
   - Start: `npm start`
   - Runtime: Node 20
3. Set env vars:
   - `DATABASE_URL` → from the Postgres instance
   - `TEAM_API_KEY` → a long random string

## Connect the Chrome extension

In `src/shared/config.js` set:

```js
export const CORRECTIONS_API_BASE_URL = "https://YOUR-SERVICE.onrender.com";
export const CORRECTIONS_API_KEY = "the-TEAM_API_KEY-from-Render";
```

Reload the unpacked extension in `chrome://extensions`.

## How the extension uses it

1. Agent polishes a reply and edits the preview before Apply.
2. Extension POSTs `{ originalDraft, aiSuggestion, humanCorrection }` to this API.
3. Later polishes GET recent corrections and inject them into the Claude prompt as style examples.

Unconfigured or offline API never blocks polish/apply — sync is best-effort.
