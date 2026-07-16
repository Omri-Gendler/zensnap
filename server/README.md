# Zensnap shared learning server

Stores **Save Correction / Good / Bad** examples so every PC learns from the same list.

## Local

```bash
cd server
LEARNING_SECRET=arbitrip-zensnap-learn node index.mjs
```

Health check: `http://localhost:8787/health`

## Deploy (Render free)

1. Push this repo (or only the `server/` folder) to GitHub.
2. [Render](https://render.com) → New → Web Service → connect the repo.
3. Root directory: `server`
4. Start command: `node index.mjs`
5. Env var: `LEARNING_SECRET=arbitrip-zensnap-learn`
6. Copy the `https://….onrender.com` URL into the extension
   (`LEARNING_API_URL` in `src/background.js`), rebuild, and redistribute.

Free Render apps sleep when idle — first sync after sleep can take ~30s.
