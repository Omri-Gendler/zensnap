import { CORRECTIONS_API_BASE_URL, CORRECTIONS_API_KEY } from "./config.js";

const FETCH_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedCorrections = null;
let cachedAt = 0;

function isConfigured() {
  return Boolean(
    CORRECTIONS_API_BASE_URL
    && !CORRECTIONS_API_BASE_URL.includes("YOUR-SERVICE")
    && CORRECTIONS_API_KEY
    && CORRECTIONS_API_KEY !== "REPLACE_WITH_RENDER_TEAM_API_KEY"
  );
}

async function apiFetch(path, options = {}) {
  if (!isConfigured()) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(`${CORRECTIONS_API_BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CORRECTIONS_API_KEY}`,
        ...(options.headers || {})
      }
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Corrections API ${response.status}: ${body || response.statusText}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRecentCorrections(limit = 12) {
  if (!isConfigured()) {
    return [];
  }

  const now = Date.now();
  if (cachedCorrections && now - cachedAt < CACHE_TTL_MS) {
    return cachedCorrections;
  }

  try {
    const data = await apiFetch(`/corrections?limit=${limit}`);
    cachedCorrections = Array.isArray(data?.corrections) ? data.corrections : [];
    cachedAt = now;
    return cachedCorrections;
  } catch (error) {
    console.warn("Failed to fetch team corrections:", error.message || error);
    return cachedCorrections || [];
  }
}

export async function saveCorrection({
  originalDraft,
  aiSuggestion,
  humanCorrection,
  language,
  operatorLabel
}) {
  if (!isConfigured()) {
    return { ok: false, skipped: true, reason: "not-configured" };
  }

  const draft = String(originalDraft || "").trim();
  const suggestion = String(aiSuggestion || "").trim();
  const correction = String(humanCorrection || "").trim();

  if (!draft || !suggestion || !correction || suggestion === correction) {
    return { ok: false, skipped: true, reason: "no-meaningful-edit" };
  }

  try {
    const data = await apiFetch("/corrections", {
      method: "POST",
      body: JSON.stringify({
        originalDraft: draft,
        aiSuggestion: suggestion,
        humanCorrection: correction,
        language: language || null,
        operatorLabel: operatorLabel || null
      })
    });

    cachedCorrections = null;
    cachedAt = 0;
    return { ok: true, correction: data?.correction || null };
  } catch (error) {
    console.warn("Failed to save team correction:", error.message || error);
    return { ok: false, error: error.message || "save-failed" };
  }
}
