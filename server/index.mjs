import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'learned.json');
const PORT = Number(process.env.PORT || 8787);
const SECRET = process.env.LEARNING_SECRET || 'arbitrip-zensnap-learn';
const MAX_EXAMPLES = Number(process.env.MAX_LEARNED || 50);

async function ensureStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch {
    await fs.writeFile(
      DATA_FILE,
      JSON.stringify({ examples: [], updatedAt: new Date().toISOString() }, null, 2)
    );
  }
}

async function readStore() {
  await ensureStore();
  const raw = await fs.readFile(DATA_FILE, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    return {
      examples: Array.isArray(parsed.examples) ? parsed.examples : [],
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return { examples: [], updatedAt: null };
  }
}

async function writeStore(examples) {
  const payload = {
    examples: examples.slice(0, MAX_EXAMPLES),
    updatedAt: new Date().toISOString(),
  };
  await ensureStore();
  await fs.writeFile(DATA_FILE, JSON.stringify(payload, null, 2));
  return payload;
}

function exampleKey(ex) {
  return `${String(ex?.correctedText || '').trim()}::${ex?.rating || 'good'}`;
}

function mergeExamples(a = [], b = []) {
  const map = new Map();
  for (const ex of [...a, ...b]) {
    if (!ex?.correctedText || String(ex.correctedText).trim().length < 8) continue;
    const key = ex.id ? `id:${ex.id}` : `text:${exampleKey(ex)}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, ex);
      continue;
    }
    const prevTs = Date.parse(prev.savedAt || 0) || 0;
    const nextTs = Date.parse(ex.savedAt || 0) || 0;
    if (nextTs >= prevTs) map.set(key, ex);
  }
  return [...map.values()]
    .sort((x, y) => (Date.parse(y.savedAt || 0) || 0) - (Date.parse(x.savedAt || 0) || 0))
    .slice(0, MAX_EXAMPLES);
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function unauthorized(res) {
  sendJson(res, 401, { ok: false, error: 'unauthorized' });
}

function readAuth(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return '';
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }

    if (url.pathname === '/health') {
      sendJson(res, 200, { ok: true, service: 'zensnap-learning' });
      return;
    }

    if (url.pathname === '/v1/learned') {
      if (readAuth(req) !== SECRET) {
        unauthorized(res);
        return;
      }

      if (req.method === 'GET') {
        const store = await readStore();
        sendJson(res, 200, {
          ok: true,
          examples: store.examples,
          count: store.examples.length,
          max: MAX_EXAMPLES,
          updatedAt: store.updatedAt,
        });
        return;
      }

      if (req.method === 'POST') {
        const body = await readBody(req);
        const store = await readStore();
        const incoming = body.example || body;
        const merged = mergeExamples(store.examples, [incoming]);
        const next = await writeStore(merged);
        sendJson(res, 200, {
          ok: true,
          examples: next.examples,
          count: next.examples.length,
          max: MAX_EXAMPLES,
          updatedAt: next.updatedAt,
        });
        return;
      }

      if (req.method === 'PUT') {
        const body = await readBody(req);
        const incoming = Array.isArray(body.examples) ? body.examples : [];
        const store = await readStore();
        const merged = mergeExamples(store.examples, incoming);
        const next = await writeStore(merged);
        sendJson(res, 200, {
          ok: true,
          examples: next.examples,
          count: next.examples.length,
          max: MAX_EXAMPLES,
          updatedAt: next.updatedAt,
        });
        return;
      }
    }

    sendJson(res, 404, { ok: false, error: 'not_found' });
  } catch (error) {
    console.error('[zensnap-learning]', error);
    sendJson(res, 500, { ok: false, error: String(error?.message || error) });
  }
});

await ensureStore();
server.listen(PORT, () => {
  console.info(
    `[zensnap-learning] listening on :${PORT} (max ${MAX_EXAMPLES} examples)`
  );
});
