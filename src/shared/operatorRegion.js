// Operator region detection.
//
// Calls ipapi.co/json once per browser session to figure out where the agent
// is sitting. The result is cached in chrome.storage.session so we don't
// hammer the API. Used as a *hint* to the prompt so the model picks the
// region-appropriate contact channels (IL inboxes vs Kyiv inboxes vs UK/US
// numbers) when the draft already invites the customer to reach out.
//
// Failure is non-fatal: we always return *something* with `confidence: "low"`
// so the prompt can fall through to its language-based defaults.

const SESSION_KEY = "arbitrip_helper_operator_region";
const REQUEST_TIMEOUT_MS = 4000;

const REGION_BY_COUNTRY = {
  IL: "il",
  UA: "kyiv"
};

const LOCALE_HINT_BY_PREFIX = {
  he: "il",
  iw: "il",
  uk: "kyiv"
};

const TIMEZONE_HINT_BY_NAME = {
  "Asia/Jerusalem": "il",
  "Asia/Tel_Aviv": "il",
  "Europe/Kiev": "kyiv",
  "Europe/Kyiv": "kyiv"
};

export async function getOperatorRegion({ navigatorRef = globalThis.navigator } = {}) {
  const cached = await readCached();
  if (cached) {
    return cached;
  }

  const localHint = guessFromLocal(navigatorRef);
  const result = await tryFetchRegion(localHint);
  await writeCached(result);
  return result;
}

export async function clearCachedOperatorRegion() {
  const session = getSessionStorage();
  if (!session) {
    return;
  }
  await session.remove(SESSION_KEY);
}

async function readCached() {
  const session = getSessionStorage();
  if (!session) {
    return null;
  }
  try {
    const data = await session.get([SESSION_KEY]);
    const cached = data[SESSION_KEY];
    if (!cached || typeof cached !== "object") {
      return null;
    }
    return cached;
  } catch {
    return null;
  }
}

async function writeCached(value) {
  const session = getSessionStorage();
  if (!session) {
    return;
  }
  try {
    await session.set({ [SESSION_KEY]: value });
  } catch {
    // Best-effort cache. Failure to write is non-fatal.
  }
}

function getSessionStorage() {
  return globalThis.chrome?.storage?.session || null;
}

function guessFromLocal(navigatorRef) {
  const language = String(navigatorRef?.language || "").toLowerCase();
  const localePrefix = language.split("-")[0];
  const localeRegion = LOCALE_HINT_BY_PREFIX[localePrefix] || null;

  let timezoneRegion = null;
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    timezoneRegion = TIMEZONE_HINT_BY_NAME[timezone] || null;
  } catch {
    timezoneRegion = null;
  }

  // Locale wins over timezone because a Kyiv agent on an Israeli laptop will
  // commonly have he-IL locale set; the timezone is the more honest signal in
  // edge cases but agents travel and locales rarely change. We surface both
  // so the caller / prompt can decide what to trust.
  return {
    localeRegion,
    timezoneRegion,
    localeRaw: language || null
  };
}

async function tryFetchRegion(localHint) {
  const baseResult = {
    region: localHint.localeRegion || localHint.timezoneRegion || "unknown",
    country: null,
    countryName: null,
    city: null,
    timezone: null,
    confidence: localHint.localeRegion || localHint.timezoneRegion ? "low" : "unknown",
    source: "local-hint",
    detectedAt: new Date().toISOString(),
    localeRaw: localHint.localeRaw
  };

  let response;
  try {
    response = await fetchWithTimeout("https://ipapi.co/json/", REQUEST_TIMEOUT_MS);
  } catch {
    return baseResult;
  }

  if (!response.ok) {
    return baseResult;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return baseResult;
  }

  if (!payload || typeof payload !== "object" || payload.error) {
    return baseResult;
  }

  const country = typeof payload.country_code === "string" ? payload.country_code.toUpperCase() : null;
  const region = country && REGION_BY_COUNTRY[country] ? REGION_BY_COUNTRY[country] : "other";

  return {
    region,
    country,
    countryName: typeof payload.country_name === "string" ? payload.country_name : null,
    city: typeof payload.city === "string" ? payload.city : null,
    timezone: typeof payload.timezone === "string" ? payload.timezone : null,
    confidence: country ? "ip" : baseResult.confidence,
    source: "ipapi.co",
    detectedAt: new Date().toISOString(),
    localeRaw: localHint.localeRaw
  };
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

export const __testing__ = {
  REGION_BY_COUNTRY,
  LOCALE_HINT_BY_PREFIX,
  TIMEZONE_HINT_BY_NAME,
  guessFromLocal
};
