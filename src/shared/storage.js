import { DEFAULT_SETTINGS, MONTHLY_LLM_CAP_USD, normalizeAnthropicModel, normalizeSpellcheckLanguage, normalizeTheme } from "./config.js";

const SETTINGS_KEY = "arbitrip_helper_settings";
const USAGE_KEY = "arbitrip_helper_usage";
const SESSION_CREDENTIALS_KEY = "arbitrip_helper_session_credentials";

export async function getSettings() {
  const data = await chrome.storage.local.get([SETTINGS_KEY]);
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(data[SETTINGS_KEY] || {})
  };

  return {
    ...settings,
    anthropicModel: normalizeAnthropicModel(settings.anthropicModel),
    theme: normalizeTheme(settings.theme),
    spellcheckLanguage: normalizeSpellcheckLanguage(settings.spellcheckLanguage)
  };
}

export async function saveSettings(settings) {
  const current = await getSettings();
  const nextSettings = {
    ...settings
  };
  if (Object.hasOwn(nextSettings, "anthropicModel")) {
    nextSettings.anthropicModel = normalizeAnthropicModel(nextSettings.anthropicModel);
  }
  if (Object.hasOwn(nextSettings, "theme")) {
    nextSettings.theme = normalizeTheme(nextSettings.theme);
  }
  if (Object.hasOwn(nextSettings, "spellcheckLanguage")) {
    nextSettings.spellcheckLanguage = normalizeSpellcheckLanguage(nextSettings.spellcheckLanguage);
  }

  await chrome.storage.local.set({
    [SETTINGS_KEY]: {
      ...current,
      ...nextSettings
    }
  });
}

export async function getSessionCredentials() {
  const storage = getSessionStorageArea();
  const data = await storage.get([SESSION_CREDENTIALS_KEY]);
  return data[SESSION_CREDENTIALS_KEY] || {};
}

export async function saveSessionCredential(provider, apiKey) {
  const storage = getSessionStorageArea();
  const credentials = await getSessionCredentials();
  credentials[provider] = apiKey;
  await storage.set({ [SESSION_CREDENTIALS_KEY]: credentials });
}

export async function clearSessionCredential(provider) {
  const storage = getSessionStorageArea();
  const credentials = await getSessionCredentials();
  delete credentials[provider];
  await storage.set({ [SESSION_CREDENTIALS_KEY]: credentials });
}

// Backward-compatible no-op exports for older loaded extension modules.
// Manual API key support was removed; these keep Chrome reloads from failing if
// a stale options/background module still imports the previous names.
export async function getCredentials() {
  return {};
}

export async function saveCredential() {
  return undefined;
}

export async function clearCredential() {
  return undefined;
}

export async function getUsage() {
  const data = await chrome.storage.local.get([USAGE_KEY]);
  const usage = data[USAGE_KEY] || {
    localRewrites: 0,
    llmRewrites: 0,
    estimatedCostUsd: 0,
    monthly: {},
    byProvider: {}
  };

  if (!usage.monthly) {
    usage.monthly = {};
  }
  if (!usage.byProvider) {
    usage.byProvider = {};
  }
  if (!usage.reservations || usage.reservations.monthKey !== getCurrentMonthKey()) {
    usage.reservations = { monthKey: getCurrentMonthKey(), totalUsd: 0, items: {} };
  }
  pruneStaleReservations(usage.reservations);
  return usage;
}

// Reservations live in chrome.storage.local, but the service worker can be
// killed mid-call (Chrome aggressively evicts MV3 workers). When that happens
// the in-memory release/commit code never runs and the reservation persists,
// silently draining the monthly cap. Sweep anything older than the TTL on
// every read so orphaned reservations don't accumulate.
const RESERVATION_TTL_MS = 5 * 60 * 1000;

function pruneStaleReservations(reservations) {
  if (!reservations || !reservations.items) {
    return;
  }
  const now = Date.now();
  let removed = 0;
  for (const [id, entry] of Object.entries(reservations.items)) {
    // Older entries (pre-TTL) were stored as plain numbers. Treat them as
    // stale on first sight so we don't carry them across the upgrade.
    if (typeof entry !== "object" || entry === null || typeof entry.at !== "number") {
      removed += entry?.amount ?? entry ?? 0;
      delete reservations.items[id];
      continue;
    }
    if (now - entry.at > RESERVATION_TTL_MS) {
      removed += entry.amount;
      delete reservations.items[id];
    }
  }
  if (removed > 0) {
    reservations.totalUsd = Number(Math.max(0, reservations.totalUsd - removed).toFixed(6));
  }
}

export async function reserveLlmBudget(estimatedCostUsd) {
  const reserve = Math.max(0, Number(estimatedCostUsd) || 0);
  const usage = await getUsage();
  const monthKey = getCurrentMonthKey();
  const current = usage.monthly[monthKey] || { estimatedCostUsd: 0, llmRewrites: 0 };
  const reservations = usage.reservations && usage.reservations.monthKey === monthKey
    ? usage.reservations
    : { monthKey, totalUsd: 0, items: {} };
  const projected = Number((current.estimatedCostUsd + reservations.totalUsd + reserve).toFixed(6));

  if (projected > MONTHLY_LLM_CAP_USD) {
    return { ok: false, reason: "would-exceed-cap", projected, capUsd: MONTHLY_LLM_CAP_USD };
  }

  const reservationId = `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  reservations.items[reservationId] = { amount: reserve, at: Date.now() };
  reservations.totalUsd = Number((reservations.totalUsd + reserve).toFixed(6));
  usage.reservations = reservations;

  await chrome.storage.local.set({ [USAGE_KEY]: usage });
  return { ok: true, reservationId, reserved: reserve, projected, capUsd: MONTHLY_LLM_CAP_USD };
}

export async function releaseLlmBudget(reservationId) {
  if (!reservationId) {
    return;
  }
  const usage = await getUsage();
  if (!usage.reservations || !usage.reservations.items[reservationId]) {
    return;
  }
  const entry = usage.reservations.items[reservationId];
  const amount = typeof entry === "object" && entry !== null ? entry.amount : entry;
  delete usage.reservations.items[reservationId];
  usage.reservations.totalUsd = Number(Math.max(0, usage.reservations.totalUsd - amount).toFixed(6));
  await chrome.storage.local.set({ [USAGE_KEY]: usage });
}

export async function recordUsage({ provider, usedLlm, estimatedCostUsd = 0, reservationId }) {
  const usage = await getUsage();
  const providerKey = provider || "unknown";
  const monthKey = getCurrentMonthKey();
  usage.localRewrites += usedLlm ? 0 : 1;
  usage.llmRewrites += usedLlm ? 1 : 0;
  usage.estimatedCostUsd = Number((usage.estimatedCostUsd + estimatedCostUsd).toFixed(6));
  if (!usage.monthly[monthKey]) {
    usage.monthly[monthKey] = { estimatedCostUsd: 0, llmRewrites: 0 };
  }
  usage.monthly[monthKey].estimatedCostUsd = Number(
    (usage.monthly[monthKey].estimatedCostUsd + estimatedCostUsd).toFixed(6)
  );
  usage.monthly[monthKey].llmRewrites += usedLlm ? 1 : 0;
  if (!usage.byProvider[providerKey]) {
    usage.byProvider[providerKey] = { calls: 0, estimatedCostUsd: 0 };
  }
  usage.byProvider[providerKey].calls += 1;
  usage.byProvider[providerKey].estimatedCostUsd = Number(
    (usage.byProvider[providerKey].estimatedCostUsd + estimatedCostUsd).toFixed(6)
  );
  if (reservationId && usage.reservations?.items?.[reservationId] !== undefined) {
    const entry = usage.reservations.items[reservationId];
    const amount = typeof entry === "object" && entry !== null ? entry.amount : entry;
    delete usage.reservations.items[reservationId];
    usage.reservations.totalUsd = Number(Math.max(0, usage.reservations.totalUsd - amount).toFixed(6));
  }
  await chrome.storage.local.set({ [USAGE_KEY]: usage });
  return usage;
}

export async function getMonthlyUsage() {
  const usage = await getUsage();
  const monthKey = getCurrentMonthKey();
  const current = usage.monthly[monthKey] || { estimatedCostUsd: 0, llmRewrites: 0 };
  const reservedUsd = usage.reservations?.monthKey === monthKey
    ? usage.reservations.totalUsd || 0
    : 0;
  const projectedUsd = Number((current.estimatedCostUsd + reservedUsd).toFixed(6));

  return {
    ...current,
    monthKey,
    capUsd: MONTHLY_LLM_CAP_USD,
    reservedUsd,
    projectedUsd,
    percentUsed: Math.min(100, Math.round((current.estimatedCostUsd / MONTHLY_LLM_CAP_USD) * 1000) / 10),
    projectedPercentUsed: Math.min(100, Math.round((projectedUsd / MONTHLY_LLM_CAP_USD) * 1000) / 10),
    isCapped: projectedUsd >= MONTHLY_LLM_CAP_USD
  };
}

export function getCurrentMonthKey(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function getSessionStorageArea() {
  if (chrome.storage.session) {
    return chrome.storage.session;
  }

  // chrome.storage.session was added in Chrome 102. The team password unlocks
  // an API key for the *session* only. Falling back to local would silently
  // persist the credential across browser restarts, breaking the security
  // contract printed to the user in Options. Refuse instead.
  throw new Error(
    "chrome.storage.session is not available. The Arbitrip Writing Helper requires Chrome 102 or newer. Please update Chrome and try again."
  );
}
