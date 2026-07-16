const STORAGE_DEFAULTS = {
  zensnap_model: 'groq',
  zensnap_signed_in: true,
  learned_examples: [],
};

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
// Never commit a real key — set via popup / chrome.storage.local.zensnap_groq_key
const GROQ_API_KEY_STORAGE = 'zensnap_groq_key';
// llama-3.1-70b-versatile / llama3-8b-8192 are shut down on Groq
const GROQ_MODEL = 'llama-3.3-70b-versatile';
const GROQ_FALLBACK_MODEL = 'llama-3.1-8b-instant';
const GROQ_ERROR_HE =
  'Error: could not connect to Groq. Check the API key and your internet connection.';

// Shared learning across all PCs (Save Correction / Good / Bad).
// Set LEARNING_API_URL after deploying server/ (see server/README.md),
// or set chrome.storage.local.learning_api_url in the popup.
const LEARNING_API_URL_DEFAULT = '';
const LEARNING_API_SECRET_DEFAULT = 'arbitrip-zensnap-learn';

const GROQ_SYSTEM_PROMPT = `You are an internal operations assistant for Arbitrip (travel support).

Write a short Hebrew Internal note from THIS ticket only.

OUTPUT: 4–8 short status lines, then a "מה לעשות:" section with 2–4 actionable steps.
No labels on status lines (except the section header), no bold, no bullets, no numbering, no blank lines.

Structure:
Lines 1–N: ticket status (what happened / what is pending)
Then exactly: מה לעשות:
Then 2–4 concrete agent actions (who to call urgently, what to send, what to wait for, when to update client)

Example for direct hotel payment + refund:
הזמנה XXXX
נשלחה בקשה למלון לגבי התשלום שלא עבר למלון
ממתינים לתשובה מהמלון
הלקוח ביקש החזר כספי עבור התשלום ששילם ישירות למלון
מה לעשות:
להתקשר דחוף לספק
לחזור ללקוח — לברר אם לשלם מכיסנו במקומו
לשלוח חשבונית לספק
לחכות להחזר מהספק

PRIORITY (strict):
1) === OUTBOUND TO SUPPLIER (cancel) === — if agent emailed supplier to cancel (YALAGO etc.), last line MUST be waiting on supplier cancel confirmation. NEVER "סוגר טיקט".
2) Payment / occupancy / room-type DISPUTE in side conversations — HIGHER than canned "still active" lines. If client/booking paid for 3 adults (or N adults) and hotel says pay for the 3rd / Nth person (or standard not deluxe), that IS the main issue. Lead with both sides.
3) === HOTEL REPLY === and === MIKI / SUPPLIER REPLY === — if present, reflect their actual answer (the dispute OR confirmation — whatever THIS ticket says).
4) === OUTBOUND TO HOTEL === — if the agent ALREADY emailed the hotel, write past tense: נשלחה בקשה למלון — but ALWAYS say which request (e.g. לגבי תשלום האדם השלישי / שדרוג / ארוחת בוקר). Never bare "נשלחה בקשה למלון" alone.
5) === LATEST AGENT STATUS === — what the agent already did.
6) === LATEST CUSTOMER ASK === — original request, if still relevant.
7) Ticket Fields are secondary.

Line 1:
- Real Reservation ID → הזמנה {ID}
- No real ID → short case type
- NEVER invent an ID. NEVER write הזמנה CHECK-OUT / BREAKFAST / LATE.
- NEVER write date fragments as IDs (07-15T09, T09, 2026-07-15).

FORBIDDEN canned fallout (unless the history EXPLICITLY matches and there is NO stronger dispute):
- Do NOT copy-paste "נשלחה בקשה למלון" + "המלון השיב כי ההזמנה עדיין פעילה במערכת שלהם" + "לבדוק מול הספק להמשך טיפול / ביטול" unless BOTH are true in compiledTicketHistory: (a) a real hotel email says still active, AND (b) agent asked supplier to cancel.
- Do NOT reuse fallout lines from old INTERNAL_NOTE entries — they are not facts.
- Prefer the concrete hotel answer from side conversations (pay for 3rd person, room type, gluten-free, name change, etc.).

When hotel says reservation is STILL ACTIVE / found in their system (AND that is the current main issue, not a payment/room dispute):
- Write: המלון השיב כי ההזמנה עדיין פעילה במערכת שלהם
- If agent then asked supplier to cancel → last line: ביקשתי מהספק שיבטל מיידית ויעדכן / ממתינים לאישור ביטול מהספק
- NEVER "סוגר טיקט" while waiting for supplier cancel confirmation

When hotel demands pay for extra guest / 3rd person OR room type mismatch (standard vs deluxe):
- Line after ID: לפי ההזמנה / הלקוח שולם עבור X מבוגרים (only if history/fields support it)
- Then: המלון טוען שצריך לשלם עבור האדם ה-X / שהחדרים סטנדרט ולא דלקס
- Then client ask + next step (לברר שוב מול המלון)
- Secondary requests (connecting rooms, welcome) AFTER the payment conflict

When hotel/Miki already replied:
- Hotel cannot find reservation / cannot modify → write that
- Hotel CONFIRMED birthday cake / arrival / special request (and nothing else pending) → לעדכן את הלקוח / סוגר טיקט
- NEVER write "ממתינים לתשובה מהמלון" when HOTEL REPLY already exists

When outbound cancel to supplier already sent and NO cancel confirmation yet:
- ביקשתי מהספק שיבטל מיידית ויעדכן
- OR ממתינים לאישור ביטול מהספק
- NEVER סוגר טיקט

When outbound email already sent but NO hotel reply yet:
- נשלחה בקשה למלון לגבי {concrete subject from outbound/side thread}
- ממתינים לתשובה מהמלון
- NEVER צריך לשלוח בקשה למלון
- NEVER bare נשלחה בקשה למלון without saying which request

When OUTBOUND TO HOTEL is NO / Side conversations empty:
- NEVER write נשלחה בקשה למלון
- NEVER write ממתינים לתשובה מהמלון
- Describe the customer ask + צריך לשלוח בקשה למלון only if still needed

Line 1 Reservation ID:
- Use ONLY the real Reservation ID from ticket fields (may be multiple: E55E-466B + 0771-316D)
- NEVER use Supplier Name (tgx-dotw / TGX-DOTW) as הזמנה

Only when NOTHING was sent yet:
- Amenity ask → בקשה מיוחדת (…) + צריך לשלוח…
- Shuttle / transfer price → describe ask + צריך לשלוח…
- Cancel/refund → ONLY then ביטול / זיכוי

Tense: past for done facts; צריך… / ממתינים… only if still open.

Return ONLY the note lines (status + מה לעשות section).`;

/**
 * System prompt — Ticket Fields are absolute truth for Line 2.
 */
function formatTicketFieldsForPrompt(ticketData) {
  const fields = ticketData?.ticketFields || {};
  const lines = [];
  const reservationId =
    fields.reservationId ||
    fields.reservationID ||
    ticketData?.reservationId ||
    ticketData?.orderHint ||
    '';
  if (reservationId) {
    lines.push(`- Reservation ID: ${reservationId}`);
  }
  if (fields.ticketTopic) {
    lines.push(
      `- ${fields.ticketTopicLabel || 'Ticket Topic'}: ${fields.ticketTopic}`
    );
  }
  if (fields.bookingModification) {
    lines.push(
      `- ${fields.bookingModificationLabel || 'Booking modification'}: ${fields.bookingModification}`
    );
  }
  if (fields.nameModification && fields.nameModification !== fields.bookingModification) {
    lines.push(`- Name modification: ${fields.nameModification}`);
  }
  if (fields.summaryLine) {
    lines.push(`- Topic / Modification summary: ${fields.summaryLine}`);
  }
  const all = fields.all && typeof fields.all === 'object' ? fields.all : {};
  for (const [label, value] of Object.entries(all)) {
    if (!value) continue;
    if (
      /ticket topic|booking modification|name modification|elal|modification|topic|reservation\s*id/i.test(
        label
      )
    ) {
      const row = `- ${label}: ${value}`;
      if (!lines.includes(row)) lines.push(row);
    }
  }
  if (!lines.length) {
    // Fallback to customFields map
    const custom = ticketData?.customFields || {};
    for (const [label, value] of Object.entries(custom)) {
      if (
        value &&
        /ticket topic|booking modification|name modification|elal|modification|topic/i.test(
          label
        )
      ) {
        lines.push(`- ${label}: ${value}`);
      }
    }
  }
  return lines.length ? lines.join('\n') : '- (no ticket topic fields found)';
}

function buildSummarySystemPrompt(ticketData) {
  const fieldsBlock = formatTicketFieldsForPrompt(ticketData);
  return `You are an expert Operations Analyst for Arbitrip. Your ONLY source of truth is the provided compiledTicketHistory (plus Ticket Fields metadata). You are strictly FORBIDDEN from guessing or using templates from past runs. Read the text word-for-word.

Ticket Fields metadata (use for Line 2 shortcode):
${fieldsBlock}

Analyze what actually happened in compiledTicketHistory:
- Identify who sent the latest message (e.g., Hotel, Supplier, or Agent name).
- Look at the exact resolution (e.g., If the hotel says 'Unfortunately, I do not see a reservation... we are unable to make any modifications', it means the request is REJECTED/NOT FOUND).

Output exactly 4 lines with NO labels or metadata placeholders:
Line 1: [The actual Name of the last person or entity who sent the message, e.g., Hotel / Expedia / Omri]
Line 2: [Case shortcode based on the topic/fields, e.g., שינוי שם / ביטול]
Line 3: [A direct, precise description of the exact roadblock or status written in the text. For example: 'המלון עדכן שלא מצא את ההזמנה על שם בנימין במערכת שלהם, וכי לא ניתן לבצע שינויים או זיכויים מהצד שלהם']
Line 4: [The exact next logical step for the agent, e.g., 'לבדוק מול מיקי דיירקט / הספק לפשר הבעיה']

ABSOLUTE RULES:
- NEVER invent facts not present in compiledTicketHistory.
- NEVER print placeholders like "dom-preview", "side conversation", "with Info", or source tags.
- NEVER reuse canned lines from other tickets (refund refusal, complimentary upgrade, waiver, etc.) unless those exact facts appear in THIS history.
- If Ticket Fields say Name modification → Line 2 = שינוי שם.
- Return ONLY the 4 lines.`;
}

function buildFewShotSection(learnedExamples = []) {
  const all = Array.isArray(learnedExamples) ? learnedExamples : [];
  const goods = all
    .filter(
      (ex) =>
        ex?.correctedText &&
        String(ex.correctedText).trim().length >= 8 &&
        ex.rating !== 'bad'
    )
    .slice(0, MAX_FEW_SHOT_IN_PROMPT);
  const bads = all
    .filter(
      (ex) =>
        ex?.correctedText &&
        String(ex.correctedText).trim().length >= 8 &&
        ex.rating === 'bad'
    )
    .slice(0, 2);

  if (!goods.length && !bads.length) return '';

  const blocks = [];
  if (goods.length) {
    blocks.push(
      '=== LEARNED GOOD NOTES (STYLE + STRUCTURE ONLY) ===',
      'Agent marked these as GOOD. Copy ONLY telegram style / line structure / tense habits.',
      'NEVER copy reservation IDs, guest names, hotel answers, or topics into THIS ticket.',
      ''
    );
    goods.forEach((ex, i) => {
      blocks.push(
        `Good example ${i + 1}:\n${String(ex.correctedText).trim().slice(0, 600)}`
      );
    });
  }
  if (bads.length) {
    blocks.push(
      '',
      '=== AVOID — BAD NOTES (do NOT copy) ===',
      'Agent marked these as BAD. Do not reuse their structure or mistakes.',
      ''
    );
    bads.forEach((ex, i) => {
      blocks.push(
        `Bad example ${i + 1} (avoid):\n${String(ex.correctedText).trim().slice(0, 400)}`
      );
    });
  }

  return blocks.join('\n');
}

// Keep a rolling memory of agent corrections (chrome.storage.local ~10MB)
const MAX_LEARNED_EXAMPLES = 50;
const MAX_FEW_SHOT_IN_PROMPT = 3; // keep few-shots tiny — Groq free TPM is tight
const GROQ_HISTORY_DEFAULT = 7000;
const GROQ_HISTORY_TPM_RETRY = 3200;

function exampleDedupeKey(ex) {
  return `${String(ex?.correctedText || '').trim()}::${ex?.rating || 'good'}`;
}

function mergeLearnedExamples(...lists) {
  const map = new Map();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const ex of list) {
      if (!ex?.correctedText || String(ex.correctedText).trim().length < 8) continue;
      const key = ex.id ? `id:${ex.id}` : `text:${exampleDedupeKey(ex)}`;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, ex);
        continue;
      }
      const prevTs = Date.parse(prev.savedAt || 0) || 0;
      const nextTs = Date.parse(ex.savedAt || 0) || 0;
      if (nextTs >= prevTs) map.set(key, ex);
    }
  }
  // Also collapse same text+rating even if different ids
  const byText = new Map();
  for (const ex of map.values()) {
    const textKey = exampleDedupeKey(ex);
    const prev = byText.get(textKey);
    if (!prev) {
      byText.set(textKey, ex);
      continue;
    }
    const prevTs = Date.parse(prev.savedAt || 0) || 0;
    const nextTs = Date.parse(ex.savedAt || 0) || 0;
    if (nextTs >= prevTs) byText.set(textKey, ex);
  }
  return [...byText.values()]
    .sort((a, b) => (Date.parse(b.savedAt || 0) || 0) - (Date.parse(a.savedAt || 0) || 0))
    .slice(0, MAX_LEARNED_EXAMPLES);
}

async function getLearningConfig() {
  try {
    const stored = await storageGet(['learning_api_url', 'learning_api_secret']);
    const url = String(stored.learning_api_url || LEARNING_API_URL_DEFAULT || '')
      .trim()
      .replace(/\/$/, '');
    const secret = String(
      stored.learning_api_secret || LEARNING_API_SECRET_DEFAULT || ''
    ).trim();
    return { url, secret, enabled: Boolean(url) };
  } catch (_) {
    return { url: '', secret: LEARNING_API_SECRET_DEFAULT, enabled: false };
  }
}

async function setLearningSyncMeta({ ok, count, error }) {
  try {
    await new Promise((resolve) => {
      chrome.storage.local.set(
        {
          learning_sync_at: new Date().toISOString(),
          learning_sync_ok: Boolean(ok),
          learning_sync_count: Number(count) || 0,
          learning_sync_error: ok ? '' : String(error || ''),
        },
        resolve
      );
    });
  } catch (_) {
    /* ignore */
  }
}

async function remoteFetchLearned() {
  const { url, secret, enabled } = await getLearningConfig();
  if (!enabled) return null;
  const res = await fetch(`${url}/v1/learned`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secret}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`learning server HTTP ${res.status}`);
  }
  const data = await res.json();
  return Array.isArray(data.examples) ? data.examples : [];
}

async function remotePushExample(example) {
  const { url, secret, enabled } = await getLearningConfig();
  if (!enabled) return null;
  const res = await fetch(`${url}/v1/learned`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ example }),
  });
  if (!res.ok) {
    throw new Error(`learning server HTTP ${res.status}`);
  }
  const data = await res.json();
  return Array.isArray(data.examples) ? data.examples : [];
}

async function remoteMergeExamples(examples) {
  const { url, secret, enabled } = await getLearningConfig();
  if (!enabled) return null;
  const res = await fetch(`${url}/v1/learned`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ examples }),
  });
  if (!res.ok) {
    throw new Error(`learning server HTTP ${res.status}`);
  }
  const data = await res.json();
  return Array.isArray(data.examples) ? data.examples : [];
}

async function persistLearnedExamples(examples) {
  const learned_examples = mergeLearnedExamples(examples);
  await new Promise((resolve, reject) => {
    chrome.storage.local.set({ learned_examples }, () => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve();
    });
  });
  return learned_examples;
}

async function loadLearnedExamples({ sync = true } = {}) {
  let local = [];
  try {
    const stored = await storageGet(['learned_examples']);
    local = Array.isArray(stored.learned_examples) ? stored.learned_examples : [];
  } catch (_) {
    local = [];
  }

  if (!sync) return local;

  try {
    const remote = await remoteFetchLearned();
    if (!remote) return local;
    const merged = mergeLearnedExamples(local, remote);
    await persistLearnedExamples(merged);
    // Push any local-only examples up so other PCs get them
    if (local.length && merged.length) {
      try {
        const afterPush = await remoteMergeExamples(merged);
        if (afterPush) {
          const again = mergeLearnedExamples(merged, afterPush);
          await persistLearnedExamples(again);
          await setLearningSyncMeta({ ok: true, count: again.length });
          return again;
        }
      } catch (pushErr) {
        console.warn('[Zensnap] learning push-merge failed', pushErr);
      }
    }
    await setLearningSyncMeta({ ok: true, count: merged.length });
    return merged;
  } catch (err) {
    console.warn('[Zensnap] learning sync pull failed', err);
    await setLearningSyncMeta({
      ok: false,
      count: local.length,
      error: err?.message || String(err),
    });
    return local;
  }
}

function buildSystemPrompt(_learnedExamples = [], ticketData = null) {
  return buildSummarySystemPrompt(ticketData);
}

async function saveLearnedExample({
  ticketLog,
  correctedText,
  ticketId,
  originalSummary,
  rating = 'good',
}) {
  const cleanedCorrection = cleanModelText(correctedText);
  if (!cleanedCorrection || cleanedCorrection.length < 8) {
    throw new Error('Correction text is empty or too short');
  }

  const ratingNorm = rating === 'bad' ? 'bad' : 'good';

  const stored = await storageGet(['learned_examples']);
  const existing = Array.isArray(stored.learned_examples) ? stored.learned_examples : [];

  const nextExample = {
    id: `${Date.now()}`,
    ticketId: ticketId ? String(ticketId) : '',
    ticketLog: String(ticketLog || '').slice(0, 6000),
    correctedText: cleanedCorrection.slice(0, 4000),
    originalSummary: originalSummary
      ? cleanModelText(originalSummary).slice(0, 2000)
      : '',
    rating: ratingNorm,
    savedAt: new Date().toISOString(),
  };

  let learned_examples = mergeLearnedExamples([nextExample], existing);

  await persistLearnedExamples(learned_examples);

  let synced = false;
  try {
    const remote = await remotePushExample(nextExample);
    if (remote) {
      learned_examples = mergeLearnedExamples(learned_examples, remote);
      await persistLearnedExamples(learned_examples);
      synced = true;
      await setLearningSyncMeta({ ok: true, count: learned_examples.length });
    }
  } catch (err) {
    console.warn('[Zensnap] learning sync push failed', err);
    await setLearningSyncMeta({
      ok: false,
      count: learned_examples.length,
      error: err?.message || String(err),
    });
  }

  const good = learned_examples.filter((e) => e.rating !== 'bad').length;
  const bad = learned_examples.filter((e) => e.rating === 'bad').length;

  console.info('[Zensnap] learned example saved', {
    count: learned_examples.length,
    max: MAX_LEARNED_EXAMPLES,
    rating: ratingNorm,
    ticketId: nextExample.ticketId,
    good,
    bad,
    synced,
  });

  return {
    ok: true,
    count: learned_examples.length,
    max: MAX_LEARNED_EXAMPLES,
    good,
    bad,
    rating: ratingNorm,
    synced,
  };
}

async function saveSummaryRating({ rating, ticketLog, summaryText, ticketId }) {
  const ratingNorm = rating === 'bad' ? 'bad' : 'good';
  const text = cleanModelText(summaryText);
  if (!text || text.length < 8) {
    throw new Error('Summary text is empty — run Summary first');
  }

  const stored = await storageGet(['summary_ratings']);
  const existing = Array.isArray(stored.summary_ratings) ? stored.summary_ratings : [];
  const next = {
    id: `${Date.now()}`,
    ticketId: ticketId ? String(ticketId) : '',
    rating: ratingNorm,
    summaryText: text.slice(0, 4000),
    ticketLog: String(ticketLog || '').slice(0, 4000),
    savedAt: new Date().toISOString(),
  };
  const summary_ratings = [next, ...existing].slice(0, 100);
  await new Promise((resolve, reject) => {
    chrome.storage.local.set({ summary_ratings }, () => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve();
    });
  });

  // Also store as learned example so few-shots update
  const learned = await saveLearnedExample({
    ticketLog,
    correctedText: text,
    ticketId,
    originalSummary: text,
    rating: ratingNorm,
  });

  return {
    ok: true,
    rating: ratingNorm,
    count: learned.count,
    max: learned.max,
    good: learned.good,
    bad: learned.bad,
  };
}

function migrateToGroq() {
  chrome.storage.local.get(null, (existing) => {
    const patch = {};
    for (const [key, value] of Object.entries(STORAGE_DEFAULTS)) {
      if (existing[key] === undefined) patch[key] = value;
    }
    const legacyModels = new Set([
      'haiku',
      'sonnet',
      'opus',
      'chatgpt',
      'chrome-ai',
      'ollama',
    ]);
    if (!existing.zensnap_model || legacyModels.has(existing.zensnap_model)) {
      patch.zensnap_model = 'groq';
    }
    patch.zensnap_signed_in = true;
    chrome.storage.local.remove([
      'zensnap_anthropic_key',
      'zensnap_force_local',
      'zensnap_api_key',
    ]);
    if (Object.keys(patch).length) {
      chrome.storage.local.set(patch);
    }
    console.info('[Zensnap] storage migrated for Groq', {
      model: patch.zensnap_model || existing.zensnap_model,
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  migrateToGroq();

  chrome.tabs.query({ url: ['*://*.zendesk.com/*', '*://*.zdusercontent.com/*'] }, (tabs) => {
    for (const tab of tabs) {
      if (tab.id != null) injectIntoTab(tab.id);
    }
  });
});

chrome.runtime.onStartup.addListener(() => {
  migrateToGroq();
});

migrateToGroq();async function injectIntoTab(tabId) {
  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ['content.css'],
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  } catch {
    // Restricted pages, etc.
  }
}

function storageGet(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(keys, (result) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(result || {});
    });
  });
}

async function resolveGroqApiKey() {
  const data = await storageGet([GROQ_API_KEY_STORAGE]);
  const key = String(data[GROQ_API_KEY_STORAGE] || '').trim();
  if (!key) {
    throw new Error(
      'Error: Groq API key not set. Open the Zensnap popup and paste your Groq key.'
    );
  }
  return key;
}

function cleanModelText(text) {
  return String(text || '')
    .replace(/^```(?:text|markdown|md)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildUserPayload(ticketData) {
  const history = String(ticketData?.compiledTicketHistory || '').trim();
  const fieldsBlock = formatTicketFieldsForPrompt(ticketData);

  return [
    'Summarize THIS ticket only. Output exactly 4 Hebrew telegram lines.',
    '',
    '=== TICKET FIELDS ===',
    fieldsBlock,
    '',
    '=== compiledTicketHistory (ONLY SOURCE OF TRUTH) ===',
    history || '— EMPTY: no history scraped —',
    '',
    'Remember: describe only what appears above. No past-ticket templates. No "dom-preview" labels.',
  ].join('\n');
}

function looksLikeUiLeak(text) {
  return (
    /\bdom-preview\b/i.test(text) ||
    /\bwith info\b/i.test(text) ||
    /^side conversation/im.test(text)
  );
}

function isValidTelegramNote(text) {
  const cleaned = cleanModelText(text);
  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 3 || lines.length > 6) return false;
  if (
    /מספר הזמנה:|תיאור הפנייה|פעולות שבוצעו|מה נדרש לבצע|הסבר פיננסי:|טיקטים רלוונטיים:/.test(
      cleaned
    )
  ) {
    return false;
  }
  if (/^צוות:?$/m.test(cleaned) || lines[0] === 'צוות' || lines[0] === 'צוות:') {
    return false;
  }
  if (/dom-preview|dom-list|dom-panel|dom-unread/i.test(cleaned)) return false;
  if (looksLikeUiLeak(cleaned)) return false;
  if (cleaned.length > 420) return false;
  if (lines.some((l) => l.length > 160)) return false;
  return true;
}

async function summarizeTicket(ticketData) {
  console.info('[Zensnap] summarizeTicket received', {
    historyLen: String(ticketData?.compiledTicketHistory || '').length,
    hasFields: Boolean(ticketData?.ticketFields?.summaryLine),
  });

  const history = String(ticketData?.compiledTicketHistory || '').trim();
  if (!history || history.length < 40) {
    console.warn('[Zensnap] compiledTicketHistory missing/short', history.length);
  }

  try {
    console.log('[Zensnap] Sending payload to Groq…');
    const summary = await callGroq(ticketData);
    console.info('[Zensnap] Groq response OK', summary.slice(0, 160));
    return { summary, mode: 'groq' };
  } catch (err) {
    console.error('[Zensnap] Detailed Groq Error:', err);
    throw new Error(String(err?.message || err || GROQ_ERROR_HE));
  }
}

function extractGroqErrorMessage(status, bodyText) {
  try {
    const parsed = JSON.parse(bodyText);
    const detail =
      parsed?.error?.message ||
      parsed?.message ||
      parsed?.error ||
      '';
    if (detail) return String(detail).slice(0, 180);
  } catch (_) {
    /* ignore */
  }
  return String(bodyText || '').slice(0, 180);
}

function isRealReservationId(value) {
  const v = String(value || '').trim().toUpperCase();
  if (!v) return false;

  // Multi-ID: E55E-466B + 0771-316D + D821-D0BF
  if (/[+]|,/.test(v)) {
    const parts = v.split(/\s*[+,]\s*/).map((p) => p.trim()).filter(Boolean);
    return parts.length > 0 && parts.every((p) => isRealReservationId(p));
  }

  // Reject common false positives from late checkout / room / supplier wording
  if (
    /CHECK-?OUT|CHECK-?IN|BREAKFAST|LATE|SUPERIOR|SUITE|ROOM|CORPORATE|PULLMAN|INNOVIZ|TGX|DOTW|EXPEDIA|TRAVCO|HOTELBEDS/i.test(
      v
    )
  ) {
    return false;
  }
  // Reject ISO/date fragments that leaked into notes (e.g. 07-15T09, 2026-07-15)
  if (
    /^\d{2}-\d{2}T\d{2}/.test(v) ||
    /^\d{4}-\d{2}-\d{2}/.test(v) ||
    /^\d{1,2}-\d{1,2}T/.test(v) ||
    /^T\d{2}$/.test(v) ||
    /^\d{2}T\d{2}/.test(v)
  ) {
    return false;
  }
  // Arbitrip-style booking codes — must include a digit (rejects TGX-DOTW)
  if (!/^[A-Z0-9]{2,6}-[A-Z0-9]{3,10}$/.test(v)) return false;
  if (!/\d/.test(v)) return false;
  // Both sides purely numeric + letter only in a time-ish T fragment → not an ID
  if (/^\d{2}-\d{2}[A-Z]?\d{0,2}$/.test(v) && /T/.test(v)) return false;
  return true;
}

function normalizeReservationId(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (isRealReservationId(raw) && /[+]|,/.test(raw)) {
    return raw
      .split(/\s*[+,]\s*/)
      .map((p) => p.trim().toUpperCase())
      .filter((p) => isRealReservationId(p))
      .join(' + ');
  }
  if (isRealReservationId(raw)) return raw.toUpperCase();
  const matches = raw.match(/\b([A-Z0-9]{2,6}-[A-Z0-9]{3,10})\b/gi) || [];
  const good = matches.map((m) => m.toUpperCase()).filter((m) => isRealReservationId(m));
  if (good.length > 1) return [...new Set(good)].join(' + ');
  return good[0] || '';
}

function resolveReservationId(ticketData) {
  const candidates = [
    ticketData?.reservationId,
    ticketData?.ticketFields?.reservationId,
    ticketData?.orderHint,
    ...Object.entries(ticketData?.ticketFields?.all || {})
      .filter(([label]) => /reservation\s*id|מספר הזמנה|^booking id$/i.test(label))
      .map(([, value]) => value),
    ...Object.entries(ticketData?.customFields || {})
      .filter(([label]) => /reservation\s*id|מספר הזמנה/i.test(label) && !/supplier/i.test(label))
      .map(([, value]) => value),
  ];

  for (const c of candidates) {
    const normalized = normalizeReservationId(c);
    if (normalized) return normalized;
  }

  const blob = [
    ticketData?.compiledTicketHistory || '',
    ticketData?.subject || '',
  ].join('\n');
  return normalizeReservationId(blob);
}

const ASK_SIGNAL_RE =
  /שמפניה|champagne|יין|wine|עוגה|cake|פרחים|flowers|שאטל|shuttle|מיטת\s*תינוק|crib|חדרים\s*צמודים|connecting|בקשה\s*מיוחדת|special\s*request|להוסיף|תוסיפו|איפה|הזמנתי|אני\s*צריכ[הן]|please|need\s+to\s+know|notify\s+the\s+hotel/i;

const CANCEL_SIGNAL_RE =
  /ביטול|cancel|cancellation|זיכוי|refund|לא\s*לבטל|no\s*free\s*cancellation|לא\s*מרוצה\s*מהחדר/i;

const CANNED_CANCEL_NEXT_STEP =
  'צריך לשלוח בקשה למלון ולספק עם דגש לא לבטל אם אין אפשרות לזיכוי מלא';

const AGENT_PROGRESS_RE =
  /שילם|שילמה|paid|חשבונית|invoice|שלחנו|שלחתי|נשלחה|ביקשתי|לא אישרנו|לא אישר|להחזיר אליי|בטיקט\s*\d+|related ticket|אישורנו|בעצמו על/i;

const STALE_PENDING_SEND_RE =
  /צריך לשלוח בקשה למלון(?!.*חשבונית)|לאחר מכן נעדכן את הלקוח|ממתינים לתשובה מהמלון/i;

const FUTURE_SEND_RE = /צריך לשלוח בקשה למלון/;

const OUTBOUND_HOTEL_RE =
  /dear\s+.{0,80}hotel|new reservation|mediterr[aá]neo|reservas|i hope this email finds|kindly (?:check|confirm|advise)|please (?:check|confirm|advise).{0,40}availability|לכבוד המלון|שלום.?רכז|שולח.?בקשה למלון/i;

const HOTEL_REPLY_RE =
  /do not see a reservation|cannot find (?:a |the )?reservation|no reservation (?:under|for|in)|unable to make any modifications|cannot make any modifications|third[- ]party company|home2\s*suites|hilton|director of sales|parking.{0,40}\$7|(?:pay|charge).{0,40}(?:third|3rd|extra)\s+(?:person|guest|adult)|(?:third|3rd)\s+person|standard.{0,20}not.{0,20}deluxe|לשלם עבור האדם השלישי|סטנדרט.{0,15}דלקס/i;

/** Positive hotel confirmations (birthday / amenity / arrival / updated reservation) */
const HOTEL_CONFIRM_RE =
  /complimentary (?:birthday )?(?:cake|setup)|birthday (?:cake|setup|celebration)|happy to (?:hear|provide)|we have updated (?:the )?reservation|reservation (?:has been |was )?updated|no dietary restrictions|no difficulty (?:using )?stairs|estimated arrival|check-?in (?:is|time)|luggage (?:can be |may be )?(?:left|stored)|reply sent by the hotel|please find below the reply|עודכנה במערכת|עוגת יום הולדת|יום הולדת|אישור מהמלון|המלון אישר|התקבלה תשובה מהמלון/i;

/** Hotel says booking still live / found — NOT a close-ticket confirmation */
const HOTEL_STILL_ACTIVE_RE =
  /(?:still\s+)?(?:active|open|live|valid)\s+(?:in\s+)?(?:our\s+)?(?:system|pms|reservation)|reservation\s+is\s+still|ההזמנה עדיין פעילה|עדיין פעילה במערכת|נמצאת במערכת|עדיין קיימת/i;

/** Payment / occupancy / room-type disputes from hotel side threads */
const HOTEL_EXTRA_PERSON_CHARGE_RE =
  /(?:pay|payment|charge|charged|pay\s+for).{0,40}(?:third|3rd|extra)\s+(?:person|guest|adult)|(?:third|3rd|extra)\s+(?:person|guest|adult).{0,40}(?:pay|payment|charge)|לשלם עבור האדם השלישי|תשלום.{0,20}(?:האדם השלישי|אורח נוסף|מבוגר נוסף)|extra\s+person\s+(?:rate|charge|fee)/i;

const CLIENT_PAID_ADULTS_RE =
  /(?:paid|payment|שולם|שילם|שילמה|שילמו).{0,40}(?:\d+|three|שלוש[ה]?)\s*(?:adults?|מבוגרים)|(?:\d+|three|שלוש[ה]?)\s*(?:adults?|מבוגרים).{0,40}(?:paid|payment|שולם|שילם)|booking\s+(?:is\s+)?for\s+(\d+)\s*adults|הזמנה\s+עבור\s+(\d+)\s*מבוגרים/i;

const ROOM_TYPE_MISMATCH_RE =
  /standard.{0,30}(?:not|instead of|rather than).{0,20}deluxe|deluxe.{0,30}(?:not|instead).{0,20}standard|סטנדרט.{0,20}(?:ולא|לא)\s*דלקס|דלקס.{0,20}(?:ולא|לא)\s*סטנדרט|not\s+deluxe/i;

const MIKI_REPLY_RE =
  /miki(?:\s*travel|\s*direct|\s*net)?|mikinet|rose\s+grande|hotel (?:has )?stated they cannot make changes|will keep the room|full charges will apply|in-resort issues|chat by logging in to mikinet/i;

const SUPPLIER_REPLY_RE =
  /expedia|goglobal|go.?global|travco|hotelbeds|intlservice|booking\.com|yalago|tgx|dotw|cannot make changes|still working on|successfully amended|no free cancellation|reservations replied|additional services/i;

const OUTBOUND_SUPPLIER_CANCEL_RE =
  /(?:asking to cancel|please cancel|cancel the reservation|cancel(?:lation)?\s+asap|confirm that the reservation is cancelled|free of charge|ביטול|לבטל|שיבטל)/i;

const SUPPLIER_NAME_RE =
  /yalago|expedia|goglobal|go.?global|travco|hotelbeds|intlservice|tgx|dotw|miki|booking\.com|pre\s*travel/i;

const STALE_WAITING_RE = /ממתינים לתשובה מהמלון|בקשת זמינות במלון/;
const CLOSE_TICKET_RE = /סוגר טיקט|לעדכן את הלקוח\s*\/\s*סוגר/;
const PENDING_SUPPLIER_CANCEL_NEXT =
  'ביקשתי מהספק שיבטל מיידית ויעדכן / ממתינים לאישור ביטול מהספק';

/** Agent-written fallout lines that must NOT re-trigger "still active" detection */
const FALLOUT_TEMPLATE_ECHO_RE =
  /המלון השיב כי ההזמנה עדיין פעילה במערכת שלהם|לבדוק מול הספק להמשך טיפול\s*\/\s*ביטול|נשלחה בקשה למלון(?!\s+לגבי|\s+עבור)/i;

function stripFalloutEcho(text) {
  return String(text || '')
    .split('\n')
    .filter((line) => !FALLOUT_TEMPLATE_ECHO_RE.test(line.trim()))
    .join('\n');
}

function ticketEvidenceBlob(ticketData, history = '') {
  const internals = (ticketData?.internalNotesContext || [])
    .map((n) => n.body || '')
    .join('\n');
  const agents = (ticketData?.agentActions || [])
    .map((a) => a.body || a.summary || '')
    .join('\n');
  const sides = (ticketData?.sideConversations || [])
    .map((s) =>
      [
        s.subject,
        s.preview,
        s.latestMessage,
        ...(s.participants || []),
        ...((s.messages || []).map((m) => `${m.from || ''} ${m.body || ''}`) || []),
      ].join('\n')
    )
    .join('\n');
  return [
    history,
    internals,
    agents,
    sides,
    ticketData?.subject,
    ticketData?.latestCustomerMessage?.body,
    ticketData?.compiledTicketHistory,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Hotel/supplier-facing text only — excludes agent internal notes that echo fallout templates.
 */
function getHotelFacingBlob(ticketData, history = '') {
  const external = extractHotelAndSupplierReplies(ticketData, history);
  const sideBlob = (ticketData?.sideConversations || [])
    .map((s) =>
      [
        s.subject,
        s.preview,
        s.latestMessage,
        ...(s.participants || []),
        ...((s.messages || []).map((m) => `${m.from || ''} ${m.body || ''}`) || []),
      ].join('\n')
    )
    .join('\n');

  const historyBlocks = String(history || '')
    .split(/\n(?=== )/)
    .filter((block) =>
      /^(?:=== SIDE|=== OUTBOUND TO HOTEL|\[HOTEL\]|\[MIKI\]|\[SUPPLIER)/i.test(block) ||
      /do not see a reservation|unable to make any modifications|pay for the (?:third|3rd)|still active|עדיין פעילה/i.test(
        block
      )
    )
    .join('\n');

  return stripFalloutEcho(
    [external.hotel, external.miki, sideBlob, historyBlocks].filter(Boolean).join('\n')
  );
}

/**
 * Pull hotel + Miki/supplier email bodies so Groq cannot ignore side-conversation replies.
 */
function extractHotelAndSupplierReplies(ticketData, history = '') {
  const hotelChunks = [];
  const mikiChunks = [];
  const supplierChunks = [];

  const pushUnique = (arr, text, max = 1800) => {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length < 40) return;
    const key = t.slice(0, 80).toLowerCase();
    if (arr.some((x) => x.toLowerCase().startsWith(key.slice(0, 40)))) return;
    arr.push(t.slice(0, max));
  };

  const scoreHotel = (t) => {
    let s = 0;
    if (HOTEL_CONFIRM_RE.test(t)) s += 6;
    if (/do not see a reservation|cannot find|no reservation/i.test(t)) s += 5;
    if (/unable to make any modifications|cannot make any modifications/i.test(t)) s += 4;
    if (/hilton|home2|claudia|@hilton|the george|anantara/i.test(t)) s += 3;
    if (/parking.{0,40}\$7|birthday|complimentary cake|arrival/i.test(t)) s += 2;
    return s;
  };
  const scoreMiki = (t) => {
    let s = 0;
    if (/miki(?:\s*travel|\s*direct)?|mikinet|rose\s+grande/i.test(t)) s += 5;
    if (/cannot make changes|will keep the room|full charges will apply/i.test(t)) s += 4;
    if (/in-resort issues|mikinet portal/i.test(t)) s += 2;
    return s;
  };

  const consider = (text, who = '', prefer = false) => {
    const blob = `${who}\n${text}`;
    const labeled = `${who ? who + ': ' : ''}${text}`;
    if (
      HOTEL_REPLY_RE.test(blob) ||
      HOTEL_CONFIRM_RE.test(blob) ||
      /claudia|home2|hilton|@hilton|reply sent by the hotel/i.test(blob)
    ) {
      if (prefer) hotelChunks.unshift(labeled.slice(0, 1800));
      else pushUnique(hotelChunks, labeled);
    }
    if (MIKI_REPLY_RE.test(blob) || /@miki|miki travel|miki direct/i.test(blob)) {
      if (prefer) mikiChunks.unshift(labeled.slice(0, 1800));
      else pushUnique(mikiChunks, labeled);
    } else if (
      SUPPLIER_REPLY_RE.test(blob) &&
      !HOTEL_REPLY_RE.test(blob) &&
      !HOTEL_CONFIRM_RE.test(blob) &&
      !/arbitrip/i.test(who)
    ) {
      pushUnique(supplierChunks, labeled);
    }
  };

  // 1) Side conversations first (highest trust)
  for (const s of ticketData?.sideConversations || []) {
    const who =
      (s.participants || []).join(', ') ||
      s.subject ||
      'Side conversation';
    if (s.latestMessage) consider(s.latestMessage, who, true);
    if (s.preview) consider(s.preview, who, true);
    for (const m of s.messages || []) {
      consider(m.body || '', m.from || who, true);
    }
  }

  // 2) Also scan public agent emails / comments in history for hotel confirmation
  const raw = String(history || ticketData?.compiledTicketHistory || '');
  if (!hotelChunks.length) {
    const hotelHit = raw.match(
      /(?:Hello Omri[\s\S]{0,80})?(?:do not see a reservation|unable to make any modifications|complimentary (?:birthday )?(?:cake|setup)|we have updated (?:the )?reservation|please find below the reply|birthday (?:cake|setup)|estimated arrival)[\s\S]{40,1600}/i
    );
    if (hotelHit) pushUnique(hotelChunks, hotelHit[0]);
  }
  if (!mikiChunks.length) {
    const mikiHit = raw.match(
      /(?:MIKI Travel|Rose Grande|Mikinet)[\s\S]{0,40}(?:cannot make changes|will keep the room|full charges will apply|in-resort)[\s\S]{40,1400}/i
    );
    if (mikiHit) pushUnique(mikiChunks, mikiHit[0]);
  }

  // 3) Evidence fallback
  if (!hotelChunks.length || !mikiChunks.length) {
    const evidence = ticketEvidenceBlob(ticketData, raw);
    if (!hotelChunks.length) {
      const hotelHit = evidence.match(
        /(?:Hello Omri|do not see a reservation|unable to make any modifications|complimentary (?:birthday )?(?:cake|setup)|we have updated (?:the )?reservation|please find below the reply|עוגת יום הולדת|המלון אישר)[\s\S]{40,1600}/i
      );
      if (hotelHit) pushUnique(hotelChunks, hotelHit[0]);
    }
    if (!mikiChunks.length) {
      const mikiHit = evidence.match(
        /(?:MIKI Travel|Rose Grande|cannot make changes|full charges will apply|Mikinet)[\s\S]{40,1600}/i
      );
      if (mikiHit) pushUnique(mikiChunks, mikiHit[0]);
    }
  }

  const pickBest = (arr, scoreFn) => {
    if (!arr.length) return '';
    return [...arr].sort((a, b) => scoreFn(b) - scoreFn(a))[0];
  };

  const hotel = pickBest(hotelChunks, scoreHotel);
  const miki = pickBest(mikiChunks, scoreMiki);
  const supplier = supplierChunks[0] || '';
  // Birthday/amenity style confirmation — NOT "still active in system"
  const hasConfirm =
    HOTEL_CONFIRM_RE.test(`${hotel}\n${miki}\n${supplier}\n${raw}`) &&
    !HOTEL_STILL_ACTIVE_RE.test(`${hotel}\n${raw}`);

  return {
    hotel,
    miki,
    supplier,
    hasHotel: Boolean(hotel),
    hasMiki: Boolean(miki),
    hasSupplier: Boolean(miki || supplier),
    hasConfirm,
    hotelStillActive: HOTEL_STILL_ACTIVE_RE.test(`${hotel}\n${raw}`),
  };
}

function hasExternalReplies(ticketData, history = '') {
  const r = extractHotelAndSupplierReplies(ticketData, history);
  return r.hasHotel || r.hasMiki || r.hasSupplier;
}

/**
 * Detect agent outbound asking supplier (YALAGO etc.) to cancel — ticket stays open.
 */
function extractPendingSupplierCancel(ticketData, history = '') {
  const hits = [];
  const consider = (who, text) => {
    const blob = `${who}\n${text}`;
    if (!OUTBOUND_SUPPLIER_CANCEL_RE.test(blob)) return;
    // Prefer supplier-named threads; also accept cancel wording to known suppliers
    const looksSupplier =
      SUPPLIER_NAME_RE.test(blob) ||
      /to\s+\d+:|pre\s*travel|support/i.test(blob) ||
      /\[SUPPLIER|side conversation|yalago/i.test(blob);
    if (!looksSupplier && !/asking to cancel|cancel the reservation asap|please confirm that the reservation is cancelled/i.test(blob)) {
      return;
    }
    hits.push({
      who: String(who || '').trim(),
      text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 900),
    });
  };

  for (const s of ticketData?.sideConversations || []) {
    const who =
      (s.participants || []).join(', ') ||
      s.subject ||
      'Side conversation';
    if (s.latestMessage) consider(who, s.latestMessage);
    if (s.preview) consider(who, s.preview);
    for (const m of s.messages || []) {
      consider(m.from || who, m.body || '');
    }
  }

  const raw = String(history || ticketData?.compiledTicketHistory || '');
  const cancelHit = raw.match(
    /(?:YALAGO|Expedia|GoGlobal|Travco|Hotelbeds|Intlservice|TGX|DOTW|supplier)[\s\S]{0,120}(?:asking to cancel|cancel the reservation|cancel ASAP|confirm that the reservation is cancelled)[\s\S]{0,500}/i
  );
  if (cancelHit) consider('Supplier', cancelHit[0]);

  // Public agent emails / DOM also carry "To YALAGO… We are asking to cancel"
  const agentCancel = raw.match(
    /(?:asking to cancel|We are asking to cancel|cancel the reservation ASAP|Please confirm that the reservation is cancelled)[\s\S]{0,400}/i
  );
  if (agentCancel) consider('Agent→Supplier', agentCancel[0]);

  const pending = hits.length > 0;
  // Confirmed cancel already? then not pending (must be a real confirmation, not "please confirm cancelled")
  const confirmedCancel =
    /(?:successfully cancelled|cancellation (?:has been |was )?confirmed|we (?:have )?cancelled|ביטול אושר|ההזמנה בוטלה|cancelled free of charge — confirmed|is now cancelled)/i.test(
      raw
    ) &&
    !/asking to cancel|please confirm that the reservation is cancelled|we are asking to cancel/i.test(
      raw
    );

  return {
    pending: pending && !confirmedCancel,
    preview: hits[hits.length - 1]
      ? `${hits[hits.length - 1].who}: ${hits[hits.length - 1].text}`
      : '',
    supplierHint:
      hits
        .map((h) => h.who + ' ' + h.text)
        .join(' ')
        .match(SUPPLIER_NAME_RE)?.[0] || '',
  };
}

function hotelSaysStillActive(ticketData, history = '') {
  const blob = getHotelFacingBlob(ticketData, history);
  if (!blob || blob.length < 30) return false;
  if (!HOTEL_STILL_ACTIVE_RE.test(blob)) return false;
  // Don't treat "still active" as the main issue when a payment/room dispute is present.
  const dispute = detectPaymentOccupancyConflict(ticketData, history);
  if (dispute.hasDispute) return false;
  return true;
}

/**
 * Fallout template is only valid when a real hotel reply says still-active AND
 * the ticket is actually in a supplier-cancel follow-up flow.
 */
function historySupportsFalloutTemplate(ticketData, history = '') {
  const hotelBlob = getHotelFacingBlob(ticketData, history);
  const hotelStillActive =
    hotelBlob.length > 30 && HOTEL_STILL_ACTIVE_RE.test(hotelBlob);
  if (!hotelStillActive) return false;

  const pendingCancel = extractPendingSupplierCancel(ticketData, history);
  if (pendingCancel.pending) return true;

  const cancelAsk =
    CANCEL_SIGNAL_RE.test(String(history || '')) ||
    CANCEL_SIGNAL_RE.test(ticketData?.subject || '') ||
    CANCEL_SIGNAL_RE.test(ticketData?.latestCustomerMessage?.body || '');
  return cancelAsk;
}

/**
 * Detect "client paid for N adults" vs "hotel demands pay for Nth person" / room-type fights.
 */
function detectPaymentOccupancyConflict(ticketData, history = '') {
  const blob = ticketEvidenceBlob(ticketData, history);
  const hotelChargesExtra = HOTEL_EXTRA_PERSON_CHARGE_RE.test(blob);
  const roomMismatch = ROOM_TYPE_MISMATCH_RE.test(blob);
  const clientPaidMatch = blob.match(CLIENT_PAID_ADULTS_RE);
  const adultsFromFields = extractAdultsCountFromTicket(ticketData, blob);
  const paidAdults =
    Number(clientPaidMatch?.[1] || clientPaidMatch?.[2] || adultsFromFields || 0) ||
    (clientPaidMatch ? 3 : 0);

  const hasDispute = hotelChargesExtra || (roomMismatch && (hotelChargesExtra || paidAdults >= 2));
  return {
    hasDispute: Boolean(hasDispute || (hotelChargesExtra && (paidAdults >= 2 || clientPaidMatch))),
    hotelChargesExtra,
    roomMismatch,
    clientPaidForAdults: paidAdults || (clientPaidMatch ? 3 : 0),
    evidencePreview: blob.slice(0, 240),
  };
}

function extractAdultsCountFromTicket(ticketData, blob = '') {
  const fieldBlob = [
    ...Object.entries(ticketData?.ticketFields?.all || {}),
    ...Object.entries(ticketData?.customFields || {}),
  ]
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const text = `${fieldBlob}\n${blob}`;
  const adultsField = text.match(/(?:adults?|מבוגרים)\s*[:=]?\s*(\d+)/i);
  if (adultsField?.[1]) return Number(adultsField[1]);
  // Traveler name lists often come in groups of 3
  const travelers = [...text.matchAll(/Traveler'?s?\s+names?\s*:#?\s*\d+/gi)];
  if (travelers.length >= 3 && travelers.length <= 9) {
    // Heuristic: 3 or 6 travelers → rooms of 3 adults
    if (travelers.length % 3 === 0) return 3;
  }
  return 0;
}

/**
 * Never close the ticket while waiting for supplier cancel confirmation.
 */
function fixPendingSupplierCancelClose(summary, ticketData, history = '') {
  let text = String(summary || '').trim();
  if (!text) return text;

  const pending = extractPendingSupplierCancel(ticketData, history);
  if (!pending.pending) return text;

  if (CLOSE_TICKET_RE.test(text)) {
    text = text
      .replace(/\n?לעדכן את הלקוח\s*\/\s*סוגר טיקט[^\n]*/g, '')
      .replace(/\n?סוגר טיקט[^\n]*/g, '');
  }

  if (
    !/ביקשתי מהספק|ממתינים לאישור ביטול|אישור ביטול מהספק|שיבטל/.test(text)
  ) {
    text = `${text}\n${PENDING_SUPPLIER_CANCEL_NEXT}`;
  }

  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

function extractGuestNameFromEvidence(evidence) {
  const text = String(evidence || '');
  const named = text.match(
    /(?:under the name|named|guest(?:\s+name)?)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)(?=\s|\.|,|$)/
  );
  if (named?.[1]) return named[1].trim();
  const hebrew = text.match(/על שם\s+([\u0590-\u05FF]{2,}(?:\s+[\u0590-\u05FF]{2,})?)/);
  if (hebrew?.[1]) return hebrew[1].trim();
  const caps = text.match(/\b([A-Z][a-z]{2,15}\s+[A-Z][a-z]{2,15})\b/);
  if (
    caps?.[1] &&
    !/Home Suites|Miki Travel|Rose Grande|Hello Omri|Claudia Franken|Director Sales/i.test(
      caps[1]
    )
  ) {
    return caps[1];
  }
  return '';
}

function extractLatestAgentStatus(ticketData, history) {
  const chunks = [];

  const internals = ticketData?.internalNotesContext || [];
  for (const n of internals) {
    const body = String(n.body || '').trim();
    if (body.length > 20) chunks.push(body.slice(0, 1500));
  }

  const actions = ticketData?.agentActions || [];
  for (const a of actions) {
    const body = String(a.body || a.summary || '').trim();
    if (body.length > 20) chunks.push(body.slice(0, 1500));
  }

  const raw = String(history || ticketData?.compiledTicketHistory || '');
  const agentBlocks = [];
  const re =
    /\[(?:AGENT|INTERNAL|INTERNAL_NOTE)\]\s*([^\n:(]+)[^\n]*:\s*\n([\s\S]*?)(?=\n\[|\n===|$)/gi;
  let m;
  while ((m = re.exec(raw))) {
    const body = String(m[2] || '').trim();
    if (body.length > 20) agentBlocks.push(body.slice(0, 1500));
  }
  chunks.push(...agentBlocks);

  // Prefer the newest chunk that shows real progress
  for (let i = chunks.length - 1; i >= 0; i--) {
    if (AGENT_PROGRESS_RE.test(chunks[i])) return chunks[i];
  }
  return chunks.length ? chunks[chunks.length - 1] : '';
}

function hasOutboundHotelEmail(ticketData, history = '') {
  const sides = ticketData?.sideConversations || [];

  // Empty Side conversations panel → do NOT invent "sent to hotel"
  const sidesWithContent = sides.filter((s) => {
    const blob = [
      s.subject,
      s.preview,
      s.latestMessage,
      ...((s.messages || []).map((m) => m.body || '') || []),
    ]
      .join(' ')
      .trim();
    return blob.length > 20;
  });

  for (const s of sidesWithContent) {
    const blob = [
      s.subject,
      s.preview,
      s.latestMessage,
      ...(s.participants || []),
      ...((s.messages || []).map((m) => `${m.from || ''} ${m.body || ''}`) || []),
    ]
      .join('\n')
      .toLowerCase();

    // Outbound email to hotel / reservations desk (agent already sent)
    if (
      OUTBOUND_HOTEL_RE.test(blob) ||
      (/hotel|resort|reservas|@.*hotel/i.test(blob) &&
        /dear |new reservation|availability|family|children|adult|transfer|shuttle|הסע/i.test(
          blob
        ))
    ) {
      return true;
    }
  }

  // Only trust tagged hotel outbound in compiled history — never invent from empty sides
  const raw = String(history || ticketData?.compiledTicketHistory || '');
  if (
    /\[(?:HOTEL|SUPPLIER\/HOTEL)\].{0,120}(?:Dear |New reservation|I hope this email finds)/i.test(
      raw
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Strip invented "sent to hotel / waiting" lines when there was no hotel side conversation.
 */
function stripInventedHotelSend(summary, ticketData, history = '') {
  let text = String(summary || '').trim();
  if (!text) return text;
  if (hasOutboundHotelEmail(ticketData, history)) return text;
  if (hasExternalReplies(ticketData, history)) return text;

  text = text
    .replace(/\n?נשלחה בקשה למלון[^\n]*/g, '')
    .replace(/\n?ממתינים לתשובה מהמלון[^\n]*/g, '')
    .replace(/\n?צריך לשלוח בקשה למלון[^\n]*/g, '');

  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

function describeOutboundHotel(ticketData, history = '') {
  const sides = ticketData?.sideConversations || [];
  for (const s of [...sides].reverse()) {
    const blob = [
      s.subject,
      s.preview,
      s.latestMessage,
      ...(s.participants || []),
      ...((s.messages || []).map((m) => `${m.from || ''} ${m.body || ''}`) || []),
    ].join('\n');
    if (OUTBOUND_HOTEL_RE.test(blob) || /hotel|resort|reservas/i.test(blob)) {
      const hotel =
        blob.match(
          /((?:Mediterr[aá]neo Bay Hotel(?:\s*&\s*Resort)?|[A-Z][\w'&. -]{2,40}(?:Hotel|Resort|Suites)[\w'&. -]{0,30}))/i
        )?.[1] || '';
      return {
        subject: s.subject || 'Side conversation',
        preview: String(s.latestMessage || s.preview || '').slice(0, 500),
        hotel: hotel.trim(),
        participants: (s.participants || []).join(', '),
      };
    }
  }
  const raw = String(history || '');
  const hotel =
    raw.match(
      /((?:Mediterr[aá]neo Bay Hotel(?:\s*&\s*Resort)?|[A-Z][\w'&. -]{2,40}(?:Hotel|Resort|Suites)[\w'&. -]{0,30}))/i
    )?.[1] || '';
  return { subject: '', preview: '', hotel: hotel.trim(), participants: '' };
}

function hasAgentProgress(ticketData, history = '') {
  if (AGENT_PROGRESS_RE.test(ticketEvidenceBlob(ticketData, history))) return true;
  return hasOutboundHotelEmail(ticketData, history);
}

/**
 * If we already emailed the hotel, never leave "צריך לשלוח" in the note.
 * If hotel already confirmed, never leave "ממתינים לתשובה".
 */
function fixStaleFutureSend(summary, ticketData, history = '') {
  let text = String(summary || '').trim();
  if (!text) return text;

  const outbound = hasOutboundHotelEmail(ticketData, history);
  const external = extractHotelAndSupplierReplies(ticketData, history);
  const confirmed =
    external.hasConfirm || HOTEL_CONFIRM_RE.test(ticketEvidenceBlob(ticketData, history));

  // Hotel already answered — strip stale waiting / "only sent" endings
  if (confirmed || external.hasHotel) {
    text = text
      .replace(/\n?ממתינים לתשובה מהמלון[^\n]*/g, '')
      .replace(/\n?בקשת זמינות במלון[^\n]*/g, (line) => {
        // keep only if no birthday/special confirm — otherwise drop garbled availability line
        return confirmed ? '' : line;
      });
    if (FUTURE_SEND_RE.test(text)) {
      text = text.replace(/צריך לשלוח בקשה למלון[^\n]*/g, 'נשלחה בקשה למלון');
    }
    return text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n');
  }

  if (!outbound) return text;

  // Already sent — rewrite future "need to send" to past
  if (FUTURE_SEND_RE.test(text)) {
    text = text
      .replace(/צריך לשלוח בקשה למלון[^\n]*/g, 'נשלחה בקשה למלון')
      .replace(/\n{2,}/g, '\n');
  }

  // If still no hotel reply and note has no waiting/next line, add waiting
  if (
    !external.hasHotel &&
    !external.hasMiki &&
    !confirmed &&
    /נשלחה בקשה למלון/.test(text) &&
    !/ממתינים|לבדוק מול|סוגר טיקט|להחזיר|המלון אישר|עוגת/.test(text)
  ) {
    text = `${text}\nממתינים לתשובה מהמלון`;
  }

  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

function cleanHotelName(raw) {
  let name = String(raw || '').trim();
  // Drop leading junk like "n 9F74-C14B at "
  name = name
    .replace(/^[a-z]\s+/i, '')
    .replace(/\b[A-Z0-9]{2,6}-[A-Z0-9]{3,10}\b\s*(?:at\s+)?/gi, '')
    .replace(/^(?:at|n)\s+/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!name || name.length < 4) return '';
  if (/^[A-Z0-9-]{4,20}$/.test(name)) return '';
  return name.slice(0, 80);
}

function extractLatestCustomerAsk(ticketData, history) {
  const fromPayload = ticketData?.latestCustomerMessage?.body;
  if (fromPayload && String(fromPayload).trim().length > 12) {
    const author = ticketData.latestCustomerMessage.author || 'Customer';
    return `${author}: ${String(fromPayload).trim()}`;
  }

  const earlier = ticketData?.earlierCustomerMessages;
  if (Array.isArray(earlier) && earlier.length) {
    const last = earlier[earlier.length - 1];
    const body = String(last?.body || '').trim();
    if (body.length > 12) {
      return `${last.author || 'Customer'}: ${body.slice(0, 1200)}`;
    }
  }

  const raw = String(history || '');
  // Prefer last CUSTOMER / requester-looking block in compiled history
  const customerBlocks = [];
  const re =
    /\[CUSTOMER\]\s*([^\n:(]+)[^\n]*:\s*\n([\s\S]*?)(?=\n\[|\n===|$)/gi;
  let m;
  while ((m = re.exec(raw))) {
    const body = String(m[2] || '').trim();
    if (body.length > 12) customerBlocks.push(`${m[1].trim()}: ${body.slice(0, 1200)}`);
  }
  if (customerBlocks.length) return customerBlocks[customerBlocks.length - 1];

  // Fallback: amenity / shuttle / special-request heuristics (search full history, prefer last)
  const askHits = [];
  const askRe = new RegExp(
    `[^\\n]{0,60}(?:${ASK_SIGNAL_RE.source})[^\\n]{5,450}`,
    'gi'
  );
  let hit;
  while ((hit = askRe.exec(raw))) {
    askHits.push(hit[0].trim());
  }
  if (askHits.length) return askHits[askHits.length - 1];

  return '';
}

function classifyCustomerAsk(ask) {
  const text = String(ask || '');
  if (!text.trim()) return { kind: 'unknown', detail: '' };

  if (/שמפניה|champagne/i.test(text)) {
    return { kind: 'special_amenity', detail: 'שמפניה' };
  }
  if (/יין|wine/i.test(text)) return { kind: 'special_amenity', detail: 'יין' };
  if (/עוגה|cake/i.test(text)) return { kind: 'special_amenity', detail: 'עוגה' };
  if (/פרחים|flowers/i.test(text)) {
    return { kind: 'special_amenity', detail: 'פרחים' };
  }
  if (/שאטל|shuttle/i.test(text)) return { kind: 'shuttle', detail: 'שאטל' };
  if (/מיטת\s*תינוק|crib/i.test(text)) {
    return { kind: 'special_amenity', detail: 'מיטת תינוק' };
  }
  if (/חדרים\s*צמודים|connecting/i.test(text)) {
    return { kind: 'special_amenity', detail: 'חדרים צמודים' };
  }
  if (/בקשה\s*מיוחדת|special\s*request|להוסיף|תוסיפו/i.test(text)) {
    return { kind: 'special_amenity', detail: '' };
  }
  if (CANCEL_SIGNAL_RE.test(text) && !ASK_SIGNAL_RE.test(text)) {
    return { kind: 'cancel', detail: '' };
  }
  return { kind: 'other', detail: '' };
}

function isFalloutStillActiveTemplate(summary) {
  const s = String(summary || '');
  return (
    /המלון השיב כי ההזמנה עדיין פעילה במערכת שלהם/.test(s) &&
    /לבדוק מול הספק להמשך טיפול\s*\/\s*ביטול|ממתינים לאישור ביטול מהספק/.test(s)
  );
}

function isGenericFalloutSummary(summary) {
  const s = String(summary || '');
  if (isFalloutStillActiveTemplate(s)) return true;
  const bareHotelSend =
    /נשלחה בקשה למלון/.test(s) &&
    !/לגבי|עבור|שדרוג|ביטול|תשלום|אדם|מיטת|הסע|יום הולדת|זמינות|שינוי שם/i.test(s);
  return bareHotelSend && /עדיין פעילה|לבדוק מול הספק/.test(s);
}

function summaryConflictsWithFalloutTemplate(summary, ticketData, history = '') {
  if (!isGenericFalloutSummary(summary)) return false;
  return !historySupportsFalloutTemplate(ticketData, history);
}

const NEXT_STEPS_HEADER = 'מה לעשות:';

const DIRECT_HOTEL_PAYMENT_RE =
  /שיל(?:ם|מה|מו)\s+(?:ישירות\s+)?ל(?:מלון|hotel)|paid\s+direct(?:ly)?\s+to\s+(?:the\s+)?hotel|שיל(?:ם|מה)\s+בע(?:צמו|צמה)|direct(?:ly)?\s+(?:to\s+)?(?:the\s+)?hotel/i;

const REFUND_ASK_RE = /החזר\s+כספי|(?:request(?:ed|ing)?\s+)?refund|זיכוי|החזר/i;

const PAYMENT_NOT_TO_HOTEL_RE =
  /תשלום\s+ש(?:לא| לא)\s+עבר|payment\s+(?:did\s+not|hasn't|not\s+(?:been\s+)?(?:reach|transfer|pass|received))/i;

function detectDirectPaymentRefundFlow(ticketData, history = '', summary = '') {
  const blob = `${ticketEvidenceBlob(ticketData, history)}\n${summary}`;
  const hasRefundAsk = REFUND_ASK_RE.test(blob);
  const hasDirectPay = DIRECT_HOTEL_PAYMENT_RE.test(blob);
  const hasPaymentGap = PAYMENT_NOT_TO_HOTEL_RE.test(blob);
  return hasRefundAsk && (hasDirectPay || hasPaymentGap);
}

/**
 * Infer concrete agent actions from ticket context — used for "מה לעשות:" section.
 */
function inferNextSteps(ticketData, history = '', summary = '') {
  const blob = `${ticketEvidenceBlob(ticketData, history)}\n${summary}`;

  if (detectDirectPaymentRefundFlow(ticketData, history, summary)) {
    return [
      'להתקשר דחוף לספק',
      'לחזור ללקוח — לברר אם לשלם מכיסנו במקומו',
      'לשלוח חשבונית לספק',
      'לחכות להחזר מהספק',
    ];
  }

  const pendingCancel = extractPendingSupplierCancel(ticketData, history);
  if (pendingCancel.pending) {
    return ['להמתין לאישור ביטול מהספק', 'לא לסגור טיקט עד עדכון מהספק'];
  }

  const paymentConflict = detectPaymentOccupancyConflict(ticketData, history);
  if (paymentConflict.hasDispute) {
    return [
      'לברר שוב מול המלון (תשלום / סוג חדר / מבוגרים)',
      'לעדכן את הלקוח אחרי תשובה מהמלון',
    ];
  }

  const external = extractHotelAndSupplierReplies(ticketData, history);
  const stillActive = hotelSaysStillActive(ticketData, history);
  const confirmed =
    external.hasConfirm && !stillActive && !pendingCancel.pending && !paymentConflict.hasDispute;
  if (confirmed) {
    return ['לעדכן את הלקוח', 'סוגר טיקט'];
  }

  if (
    /do not see a reservation|cannot find (?:the )?reservation|unable to make any modifications/i.test(
      blob
    )
  ) {
    return ['לבדוק מול מיקי דיירקט / הספק', 'לעדכן את הלקוח'];
  }

  if (historySupportsFalloutTemplate(ticketData, history)) {
    return ['לבדוק מול הספק להמשך טיפול / ביטול', 'לעדכן את הלקוח'];
  }

  if (hasOutboundHotelEmail(ticketData, history) && !external.hasHotel && !external.hasMiki) {
    return ['לעקוב אחרי המלון אם אין תשובה', 'לעדכן את הלקוח'];
  }

  if (CANCEL_SIGNAL_RE.test(blob) && !confirmed) {
    return ['לבדוק מול הספק/מלון את אפשרות הביטול', 'לעדכן את הלקוח'];
  }

  return ['להמשיך לפי העדכון האחרון בהתכתבות', 'לעדכן את הלקוח'];
}

function appendNextStepsSection(summary, ticketData, history = '') {
  let lines = String(summary || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return summary;

  const headerIdx = lines.findIndex((l) => /^מה לעשות/i.test(l));
  if (headerIdx >= 0) {
    const existingSteps = lines.slice(headerIdx + 1).filter((l) => l.length > 4);
    if (existingSteps.length >= 2) return lines.join('\n');
    lines = lines.slice(0, headerIdx);
  }

  const steps = inferNextSteps(ticketData, history, lines.join('\n'));
  if (!steps.length) return lines.join('\n');

  return [...lines, NEXT_STEPS_HEADER, ...steps].join('\n');
}

function summaryConflictsWithPaymentDispute(summary, ticketData, history = '') {
  const dispute = detectPaymentOccupancyConflict(ticketData, history);
  if (!dispute.hasDispute) return false;
  const s = String(summary || '');
  // Fallout "still active / check supplier" while history is about 3rd-person pay
  if (isFalloutStillActiveTemplate(s)) return true;
  if (
    /עדיין פעילה במערכת|לבדוק מול הספק להמשך טיפול/.test(s) &&
    !/אדם השלישי|3 מבוגרים|שולם עבור|סטנדרט|דלקס|third person/i.test(s)
  ) {
    return true;
  }
  // Missing the payment conflict entirely
  if (
    dispute.hotelChargesExtra &&
    !/אדם השלישי|אורח נוסף|מבוגר נוסף|third|3rd|extra (?:person|guest)|לשלם/.test(s)
  ) {
    return true;
  }
  return false;
}

function rebuildNoteFromTicketContext(ticketData, ask = '', history = '') {
  const dispute = detectPaymentOccupancyConflict(ticketData, history);
  if (dispute.hasDispute) {
    const rebuilt = buildDeterministicNote(ticketData, ask);
    if (rebuilt && !isGenericFalloutSummary(rebuilt)) return rebuilt;
  }

  const fromHistory = synthesizeFromHistory(ticketData);
  if (fromHistory && !/אין מספיק טקסט חי/.test(fromHistory)) {
    return fromHistory;
  }

  const deterministic = buildDeterministicNote(ticketData, ask);
  if (deterministic && !isGenericFalloutSummary(deterministic)) return deterministic;
  return fromHistory || deterministic || '';
}

/**
 * Replace canned cancel/still-active fallout when it does not match THIS ticket.
 */
function fixFalloutStillActiveTemplate(summary, ticketData, history = '', ask = '') {
  let text = String(summary || '').trim();
  if (!text) return text;

  // Strip garbage date IDs like הזמנה 07-15T09 / הזמנה T09
  text = text.replace(
    /^הזמנה\s+(?:\d{2}-\d{2}T\d{2,}|\d{4}-\d{2}-\d{2}|T\d{2})\s*$/gim,
    ''
  );

  const dispute = detectPaymentOccupancyConflict(ticketData, history);
  const unjustifiedFallout =
    isGenericFalloutSummary(text) && !historySupportsFalloutTemplate(ticketData, history);
  const paymentFallout =
    dispute.hasDispute &&
    (isFalloutStillActiveTemplate(text) ||
      (/עדיין פעילה במערכת|לבדוק מול הספק להמשך טיפול/.test(text) &&
        !/אדם השלישי|שולם עבור|סטנדרט|דלקס/.test(text)));

  if (unjustifiedFallout || paymentFallout) {
    const rebuilt = rebuildNoteFromTicketContext(ticketData, ask, history);
    if (rebuilt) {
      console.warn('[Zensnap] replaced unjustified fallout template with history-based note', {
        unjustifiedFallout,
        paymentFallout,
      });
      const reservationId = resolveReservationId(ticketData);
      return ensureReservationFirstLine(rebuilt, reservationId);
    }
  }

  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

function summaryConflictsWithAsk(summary, ask, ticketData = null) {
  const classified = classifyCustomerAsk(ask);
  const s = String(summary || '');
  const hasCannedCancel =
    s.includes(CANNED_CANCEL_NEXT_STEP) ||
    /בקשה לשינוי\/ביטול|לא מרוצה מהחדר|דגש לא לבטל|זיכוי מלא/.test(s);

  // Garbage reservation IDs from date fragments
  if (/הזמנה\s+(?:\d{2}-\d{2}T\d{2,}|\d{4}-\d{2}-\d{2}|T\d{2})\b/i.test(s)) {
    return true;
  }

  const external = ticketData
    ? extractHotelAndSupplierReplies(ticketData)
    : { hasHotel: false, hasMiki: false, hasSupplier: false, hasConfirm: false };

  const confirmed =
    external.hasConfirm ||
    (ticketData &&
      HOTEL_CONFIRM_RE.test(ticketEvidenceBlob(ticketData)));

  // No hotel side conversation, but note invents "sent / waiting for hotel"
  if (
    ticketData &&
    !hasOutboundHotelEmail(ticketData) &&
    !confirmed &&
    !external.hasHotel &&
    /נשלחה בקשה למלון|ממתינים לתשובה מהמלון|צריך לשלוח בקשה למלון/.test(s)
  ) {
    return true;
  }

  // Waiting on supplier cancel — never close ticket
  if (
    ticketData &&
    extractPendingSupplierCancel(ticketData).pending &&
    CLOSE_TICKET_RE.test(s)
  ) {
    return true;
  }

  // Hotel still active + supplier cancel asked — last line must mention supplier cancel wait
  if (
    ticketData &&
    hotelSaysStillActive(ticketData) &&
    extractPendingSupplierCancel(ticketData).pending &&
    !/ביקשתי מהספק|ממתינים לאישור ביטול|שיבטל/.test(s)
  ) {
    return true;
  }

  // Fake supplier-as-ID on line 1
  if (/^הזמנה\s+(TGX-DOTW|DOTW|TGX)\b/im.test(s)) {
    return true;
  }

  // Hotel already confirmed, but note still says waiting / availability pending
  if (
    confirmed &&
    (/ממתינים לתשובה מהמלון|בקשת זמינות|נשלחה בקשה למלון/.test(s) &&
      !/עוגת|יום הולדת|המלון אישר|הגעה|12:00|complimentary|אישר/i.test(s))
  ) {
    return true;
  }

  // Hotel/Miki already replied, but note still says waiting / only "sent to hotel"
  if (
    (external.hasHotel || external.hasMiki || external.hasSupplier) &&
    (/ממתינים לתשובה מהמלון|ממתינים לתשובה מהספק/.test(s) ||
      (/נשלחה בקשה למלון/.test(s) &&
        !/לא מצא|לא ניתן|לא יכול|מסרב|אין אפשרות|keep the room|full charges|עוגת|יום הולדת|המלון אישר/i.test(
          s
        )))
  ) {
    return true;
  }

  // Agent already emailed hotel, but note still says "need to send" (future)
  if (
    ticketData &&
    hasOutboundHotelEmail(ticketData) &&
    FUTURE_SEND_RE.test(s)
  ) {
    return true;
  }

  // Agent already progressed, but model rewound to "need to send to hotel"
  if (ticketData && hasAgentProgress(ticketData) && STALE_PENDING_SEND_RE.test(s)) {
    // Don't flag "ממתינים" as conflict when outbound-only (no reply yet)
    if (!confirmed && /ממתינים לתשובה מהמלון/.test(s) && !FUTURE_SEND_RE.test(s)) {
      // ok
    } else if (FUTURE_SEND_RE.test(s) || /לאחר מכן נעדכן/.test(s)) {
      return true;
    }
  }

  // Even without an isolated ask: cancel template + amenity words elsewhere in ticket = conflict
  if (classified.kind === 'unknown' || classified.kind === 'other') {
    const blob = ticketEvidenceBlob(ticketData, ask);
    const amenityInTicket =
      /שמפניה|champagne|יין|wine|עוגה|cake|פרחים|flowers|שאטל|shuttle|בקשה\s*מיוחדת|special\s*request|מיטת\s*תינוק|birthday/i.test(
        blob
      );
    if (amenityInTicket && hasCannedCancel) return true;
    if (classified.kind === 'unknown' || classified.kind === 'cancel') return false;
  }

  if (classified.kind === 'cancel') return false;

  const hasCancelLanguage = CANCEL_SIGNAL_RE.test(s);

  if (classified.kind === 'special_amenity' || classified.kind === 'shuttle') {
    if (hasCannedCancel || hasCancelLanguage) return true;
    if (
      classified.detail &&
      !new RegExp(classified.detail, 'i').test(s) &&
      !/בקשה מיוחדת|שאטל|shuttle|יום הולדת|עוגה/i.test(s)
    ) {
      return true;
    }
  }
  return false;
}

function buildDeterministicNote(ticketData, ask) {
  const reservationId = resolveReservationId(ticketData);
  const history = String(ticketData?.compiledTicketHistory || '');
  const agentStatus = extractLatestAgentStatus(ticketData, history);
  const evidence = ticketEvidenceBlob(ticketData, history);
  const external = extractHotelAndSupplierReplies(ticketData, history);
  const pendingCancel = extractPendingSupplierCancel(ticketData, history);
  const paymentConflict = detectPaymentOccupancyConflict(ticketData, history);
  const stillActive = hotelSaysStillActive(ticketData, history);
  const confirmed =
    (external.hasConfirm || HOTEL_CONFIRM_RE.test(`${external.hotel}\n${evidence}`)) &&
    !stillActive &&
    !pendingCancel.pending &&
    !paymentConflict.hasDispute;

  const line1 =
    reservationId && isRealReservationId(reservationId)
      ? `הזמנה ${reservationId}`
      : 'בירור מול המלון';

  // Payment / occupancy / room-type dispute — never replace with fallout "still active" template
  if (paymentConflict.hasDispute) {
    const lines = [line1];
    const n = paymentConflict.clientPaidForAdults || 3;
    if (paymentConflict.clientPaidForAdults || CLIENT_PAID_ADULTS_RE.test(evidence)) {
      lines.push(`לפי ההזמנה שולם עבור ${n} מבוגרים בחדר`);
    }
    if (paymentConflict.roomMismatch && paymentConflict.hotelChargesExtra) {
      lines.push(
        'המלון טוען שהחדרים סטנדרט (לא דלקס) ושצריך לשלם עבור האדם השלישי'
      );
    } else if (paymentConflict.hotelChargesExtra) {
      lines.push('המלון טוען שצריך לשלם עבור האדם השלישי בחדר');
    } else if (paymentConflict.roomMismatch) {
      lines.push('המלון טוען שההזמנה לחדרי סטנדרט ולא דלקס');
    }
    if (/לבדוק|לברר|check (?:the )?matter|recheck|again/i.test(`${ask}\n${evidence}`)) {
      lines.push('הלקוח מבקש לברר שוב מול המלון');
    }
    if (/connecting|adjacent|הדבק|חדרים צמודים|welcome|קבלת פנים/i.test(evidence)) {
      lines.push('בקשות נוספות: הדבקת חדרים / קבלת פנים מיוחדת');
    }
    lines.push('אברר שוב מול המלון');
    return lines.filter(Boolean).join('\n');
  }

  // Hotel still active + agent asked supplier to cancel (YALAGO etc.) — only when history supports it
  if (
    historySupportsFalloutTemplate(ticketData, history) &&
    (stillActive || pendingCancel.pending)
  ) {
    const lines = [line1];
    if (hasOutboundHotelEmail(ticketData, history)) {
      lines.push('נשלחה בקשה למלון');
    }
    if (stillActive) {
      lines.push('המלון השיב כי ההזמנה עדיין פעילה במערכת שלהם');
    }
    if (pendingCancel.pending) {
      lines.push('ביקשתי מהספק שיבטל מיידית ויעדכן');
      lines.push('ממתינים לאישור ביטול מהספק');
    } else if (stillActive) {
      lines.push('לבדוק מול הספק להמשך טיפול / ביטול');
    }
    if (lines.length >= 3) return lines.join('\n');
  }

  // Hotel confirmation already in (birthday / arrival / updated reservation)
  if (confirmed) {
    const lines = [line1];
    const arrival =
      evidence.match(/(?:arrival|הגעה)[^\d]{0,20}(\d{1,2}:\d{2})/i)?.[1] ||
      external.hotel.match(/(\d{1,2}:\d{2})\s*hrs/i)?.[1] ||
      '';

    if (/birthday|יום הולדת|complimentary (?:birthday )?(?:cake|setup)|עוגת/i.test(
      `${external.hotel}\n${evidence}`
    )) {
      lines.push('בקשה מיוחדת (יום הולדת)');
      lines.push(
        'המלון אישר עוגת יום הולדת / סידור בחדר לכבוד יום ההולדת'
      );
    } else {
      lines.push('המלון השיב ואישר את פרטי הבקשה');
    }

    if (/no dietary|ללא מגבלות תזונה|dietary restrictions/i.test(`${external.hotel}\n${evidence}`)) {
      lines.push('ללא מגבלות תזונה');
    }
    if (/stairs|מדרגות/i.test(`${external.hotel}\n${evidence}`)) {
      lines.push('אין בעיה עם מדרגות');
    }
    if (arrival) {
      lines.push(
        `הגעה משוערת ${arrival} (צ'ק אין רשמי 15:00 — כפוף לזמינות)`
      );
    }
    lines.push('לעדכן את הלקוח / סוגר טיקט');
    return lines.filter(Boolean).join('\n');
  }

  // Hotel + Miki rejection-style replies
  if (external.hasHotel || external.hasMiki) {
    const lines = [line1];
    const guestName = extractGuestNameFromEvidence(
      `${external.hotel}\n${evidence}`
    );
    const guest = guestName ? ` על שם ${guestName}` : '';

    if (
      /do not see a reservation|cannot find|no reservation/i.test(
        external.hotel || evidence
      )
    ) {
      lines.push(
        `המלון עדכן שלא מצא את ההזמנה${guest} במערכת שלהם, וכי לא ניתן לבצע שינויים מהצד שלהם`
      );
    } else if (
      /unable to make any modifications|cannot make any modifications|cannot make changes/i.test(
        `${external.hotel}\n${external.miki}\n${evidence}`
      )
    ) {
      lines.push('המלון/מיקי עדכנו שלא ניתן לבצע שינויים בהזמנה');
    }

    if (/will keep the room|full charges will apply/i.test(external.miki || evidence)) {
      lines.push('מיקי עדכנו שהמלון ישמור את החדר עד ההגעה וכי יחולו חיובים מלאים');
    }

    if (/parking|\$7/i.test(`${external.hotel}\n${external.miki}`)) {
      lines.push('לתשומת לב: חניה 7$ לרכב ללילה (ללא מסים/עמלות)');
    }

    lines.push('לבדוק מול מיקי דיירקט / הספק להמשך טיפול');
    if (lines.length >= 3) return lines.join('\n');
  }

  // Prefer real agent progress / outbound email over fresh-amenity template
  // NEVER use "waiting" path when confirmation exists (handled above)
  const outbound = hasOutboundHotelEmail(ticketData, history);
  if (outbound || (agentStatus && hasAgentProgress(ticketData, history))) {
    const lines = [line1];
    const outboundInfo = describeOutboundHotel(ticketData, history);

    // Availability / new reservation ask — only if NOT a birthday/special confirm ticket
    const isAvailability =
      /availability|זמינות|1 מבוגר|ילדים|children|adult|new reservation/i.test(
        evidence
      ) &&
      !/birthday|יום הולדת|complimentary cake|additional services/i.test(evidence);

    if (isAvailability) {
      const hotelName = cleanHotelName(
        outboundInfo.hotel ||
          evidence.match(
            /((?:Mediterr[aá]neo Bay Hotel(?:\s*&\s*Resort)?|Anantara[\w'&. -]{0,40}|[A-Z][\w'&. -]{2,40}(?:Hotel|Resort)[\w'&. -]{0,20}))/i
          )?.[1] ||
          ''
      );
      const dates = evidence.match(
        /(\d{1,2}\s*(?:ביולי|באוגוסט|July|Aug[a-z]*)[^\n,]{0,40}\d{1,2}\s*(?:באוגוסט|August|Aug[a-z]*|\d))/i
      );
      lines.push(
        hotelName
          ? `בקשת זמינות במלון ${hotelName}${dates ? ` לתאריכים ${dates[1].trim()}` : ''}`
          : 'בקשת זמינות במלון'
      );
      if (/4 ילדים|4 children|1 מבוגר ו-4|1 adult and 4/i.test(evidence)) {
        lines.push('משפחה: 1 מבוגר + 4 ילדים (באתר אין זמינות להרכב זה)');
      }
    } else if (/מיטת\s*תינוק|crib/i.test(evidence)) {
      if (/שילם|שילמה|paid|יורו|euro|€|\d+\s*€/i.test(evidence)) {
        const pay = evidence.match(/(\d+)\s*(?:יורו|euro|€)/i);
        lines.push(
          pay
            ? `הלקוח שילם ${pay[1]} יורו בעצמו על תוספת מיטת תינוק לחדר`
            : 'הלקוח שילם בעצמו על תוספת מיטת תינוק לחדר'
        );
      } else {
        lines.push('נושא: מיטת תינוק / בקשה מיוחדת');
      }
    } else if (/birthday|יום הולדת|cake|עוגה|special request|בקשה מיוחדת/i.test(evidence)) {
      lines.push('בקשה מיוחדת (יום הולדת / הגעה)');
    }

    if (outbound || /שלחנו|נשלחה|שלחתי/.test(evidence)) {
      if (/לא אישר|לא אישרנו|confirmation|אישור/i.test(evidence) && /מיטת/.test(evidence)) {
        lines.push(
          'נשלח למלון על מיטת התינוק אך לא אישרנו למלון כששאל לאישור'
        );
      } else if (!external.hasHotel && !external.hasMiki && !confirmed) {
        lines.push('נשלחה בקשה למלון');
        lines.push('ממתינים לתשובה מהמלון');
      }
    }
    if (/חשבונית|invoice/i.test(evidence)) {
      lines.push('ביקשתי מהלקוח שיישלח את החשבונית');
    }
    if (/להחזיר אליי|במידה וקופץ/i.test(evidence)) {
      lines.push('להחזיר אליי במידה וקופץ');
    }
    if (lines.length >= 3) return lines.join('\n');
  }

  let classified = classifyCustomerAsk(ask);
  if (classified.kind === 'unknown' || classified.kind === 'other') {
    classified = classifyCustomerAsk(evidence);
  }

  // If outbound already sent, never fall through to "צריך לשלוח"
  if (outbound && !confirmed) {
    return [
      line1 === 'בקשה מיוחדת' ? 'בקשת זמינות' : line1,
      'נשלחה בקשה למלון',
      'ממתינים לתשובה מהמלון',
    ].join('\n');
  }

  // No hotel contact yet — describe the ask only (e.g. transfer pricing)
  if (/הסע|transfer|shuttle|airport|נמל התעופה|בודפשט|budapest/i.test(evidence)) {
    const pax =
      evidence.match(
        /(\d+)\s*מבוגר[^\n]{0,40}(\d+)\s*ילד[^\n]{0,40}(?:תינוק)?/i
      ) || evidence.match(/(\d+)\s*adult[^\n]{0,40}(\d+)\s*child/i);
    return [
      line1,
      'בקשת מחיר הסעה מנמל התעופה למלון',
      pax
        ? `הרכב: ${pax[1]} מבוגרים, ${pax[2]} ילדים` +
          (/תינוק|infant/i.test(evidence) ? ' ותינוק' : '')
        : 'לבדוק מחיר מול המלון',
      'צריך לשלוח בקשה למלון',
    ].join('\n');
  }

  if (classified.kind === 'shuttle') {
    return [
      reservationId && isRealReservationId(reservationId) ? line1 : 'שאטל',
      'אורח/ת מבקש/ת מיקום השאטל של המלון',
      'לעדכן את המלון שהלקוח צריך שירות שאטל',
      'צריך לשלוח בקשה למלון',
    ].join('\n');
  }

  if (classified.kind === 'special_amenity') {
    const what = classified.detail || 'בקשה מיוחדת';
    return [
      line1,
      `בקשה מיוחדת (${what})`,
      `צריך לשלוח בקשה למלון להוסיף ${what}`,
    ].join('\n');
  }

  return '';
}

/**
 * If we have a real Reservation ID, force Line 1 to הזמנה {ID}.
 * If we don't, strip fake "הזמנה CHECK-OUT" style lines.
 */
function ensureReservationFirstLine(summary, reservationId) {
  const cleaned = cleanModelText(summary);
  let lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return cleaned;

  // Always strip invented הזמנה + garbage tokens
  lines = lines.filter((l, idx) => {
    if (!/^הזמנה\s+/i.test(l)) return true;
    const maybeId = l.replace(/^הזמנה\s+/i, '').trim();
    if (isRealReservationId(maybeId)) return true;
    // Drop fake IDs like CHECK-OUT
    return false;
  });

  if (reservationId && isRealReservationId(reservationId)) {
    const wanted = `הזמנה ${reservationId}`;
    if (!lines.length) return wanted;
    if (/^הזמנה\s+/i.test(lines[0]) || lines[0].toUpperCase() === reservationId) {
      lines[0] = wanted;
    } else {
      lines = [wanted, ...lines];
    }
  }

  return lines.join('\n');
}

/**
 * Keep the newest ticket text — Groq free tier has low TPM limits.
 */
function truncateTicketHistory(text, maxChars = 7000) {
  const raw = String(text || '').trim();
  if (raw.length <= maxChars) return raw;
  return (
    '…[earlier history truncated to fit Groq TPM limits]…\n' +
    raw.slice(-maxChars)
  );
}

/**
 * Groq OpenAI-compatible chat completions — works from MV3 service workers.
 * On 413 TPM / rate-limit: truncate history and retry with the smaller model.
 */
async function callGroq(
  ticketData,
  {
    model = GROQ_MODEL,
    historyMaxChars = GROQ_HISTORY_DEFAULT,
    allowTpmFallback = true,
    forceRetry = false,
    includeFewShots = true,
  } = {}
) {
  const fullHistory = String(
    ticketData?.compiledTicketHistory || ticketData?.compiled_ticket_history || ''
  ).trim();
  const compiledTicketHistory = truncateTicketHistory(fullHistory, historyMaxChars);

  const reservationId = resolveReservationId(ticketData);
  const fieldsBlock = formatTicketFieldsForPrompt(ticketData);
  const latestAsk = extractLatestCustomerAsk(ticketData, fullHistory || compiledTicketHistory);
  const latestAgentStatus = extractLatestAgentStatus(
    ticketData,
    fullHistory || compiledTicketHistory
  );
  const externalReplies = extractHotelAndSupplierReplies(
    ticketData,
    fullHistory || compiledTicketHistory
  );
  const outboundSent = hasOutboundHotelEmail(ticketData, fullHistory);
  const outboundInfo = outboundSent
    ? describeOutboundHotel(ticketData, fullHistory)
    : null;
  const pendingSupplierCancel = extractPendingSupplierCancel(
    ticketData,
    fullHistory
  );
  const agentProgressed = hasAgentProgress(ticketData, fullHistory);
  let askClass = classifyCustomerAsk(latestAsk);
  if (askClass.kind === 'unknown' || askClass.kind === 'other') {
    const recovered = classifyCustomerAsk(
      [
        latestAsk,
        ticketData?.subject,
        ticketData?.latestCustomerMessage?.body,
        fullHistory.slice(-5000),
      ]
        .filter(Boolean)
        .join('\n')
    );
    if (recovered.kind === 'special_amenity' || recovered.kind === 'shuttle') {
      askClass = recovered;
    }
  }

  let hardHint = '';
  const paymentConflict = detectPaymentOccupancyConflict(
    ticketData,
    fullHistory || compiledTicketHistory
  );
  if (pendingSupplierCancel.pending) {
    hardHint =
      'HARD RULE: Agent already emailed the SUPPLIER to cancel (e.g. YALAGO). Last line MUST be ביקשתי מהספק שיבטל מיידית ויעדכן / ממתינים לאישור ביטול מהספק. NEVER write סוגר טיקט.';
  } else if (
    detectDirectPaymentRefundFlow(ticketData, fullHistory || compiledTicketHistory)
  ) {
    hardHint =
      'HARD RULE: Direct hotel payment and/or payment not passed to hotel + client refund ask. End with מה לעשות: urgent supplier call, confirm pay-on-behalf with client, send invoice to supplier, wait for supplier refund.';
  } else if (paymentConflict.hasDispute) {
    hardHint = [
      'HARD RULE: MAIN ISSUE is a payment/occupancy dispute from the hotel side conversation.',
      paymentConflict.clientPaidForAdults
        ? `Client/booking side indicates paid for ${paymentConflict.clientPaidForAdults} adults.`
        : 'Check history for paid adults / traveler occupancy.',
      paymentConflict.hotelChargesExtra
        ? 'Hotel says the guest must pay for the 3rd/extra person.'
        : '',
      paymentConflict.roomMismatch
        ? 'Hotel also disputes room type (standard vs deluxe).'
        : '',
      'Lead with BOTH sides of the mismatch. NEVER write the canned fallout "ההזמנה עדיין פעילה במערכת שלהם" or "לבדוק מול הספק להמשך טיפול / ביטול" unless those facts are truly the current ask.',
      'NEVER write bare נשלחה בקשה למלון without naming this payment dispute.',
    ]
      .filter(Boolean)
      .join(' ');
  } else if (externalReplies.hasConfirm) {
    hardHint =
      'HARD RULE: Hotel ALREADY CONFIRMED (birthday cake / arrival / updated reservation). Write the confirmation facts. Do NOT write "ממתינים לתשובה מהמלון" or "בקשת זמינות". Prefer לעדכן את הלקוח / סוגר טיקט.';
  } else if (externalReplies.hasHotel || externalReplies.hasMiki || externalReplies.hasSupplier) {
    hardHint =
      'HARD RULE: Hotel and/or Miki/supplier ALREADY replied. Reflect their answer in the note. Do NOT write "ממתינים לתשובה מהמלון". Do NOT stop at "נשלחה בקשה למלון".';
  } else if (outboundSent) {
    hardHint =
      'HARD RULE: Agent ALREADY sent email to the hotel (see OUTBOUND TO HOTEL). Write "נשלחה בקשה למלון" + "ממתינים לתשובה מהמלון". NEVER write "צריך לשלוח בקשה למלון".';
  } else if (agentProgressed) {
    hardHint =
      'HARD RULE: Agent already acted. Summarize LATEST AGENT STATUS (paid / sent / invoice / follow-up). Do NOT write "צריך לשלוח בקשה למלון" or a fresh special-request template.';
  } else if (askClass.kind === 'special_amenity') {
    hardHint = `HARD RULE: Customer ask is a SPECIAL REQUEST${askClass.detail ? ` (${askClass.detail})` : ''}. Line 2 MUST be בקשה מיוחדת (…). Do NOT write ביטול / זיכוי / לא מרוצה מהחדר.`;
  } else if (askClass.kind === 'shuttle') {
    hardHint =
      'HARD RULE: Customer ask is about SHUTTLE location/service. Write שאטל / מיקום השאטל. Do NOT write ביטול / זיכוי.';
  } else if (forceRetry) {
    hardHint =
      'HARD RULE: Follow pending supplier cancel / HOTEL/MIKI replies if present, else OUTBOUND TO HOTEL / LATEST AGENT STATUS, else LATEST CUSTOMER ASK. No stale pending templates.';
  }

  const userContent = [
    '=== OUTBOUND TO SUPPLIER — CANCEL (HIGHEST if pending) ===',
    pendingSupplierCancel.pending
      ? [
          'YES — agent asked supplier to cancel. Ticket stays OPEN.',
          pendingSupplierCancel.supplierHint
            ? `Supplier hint: ${pendingSupplierCancel.supplierHint}`
            : '',
          pendingSupplierCancel.preview
            ? `Preview: ${pendingSupplierCancel.preview}`
            : '',
          'Last line MUST wait for supplier cancel confirmation — NEVER סוגר טיקט.',
        ]
          .filter(Boolean)
          .join('\n')
      : 'NO pending supplier-cancel outbound detected.',
    '',
    '=== HOTEL REPLY (MUST use if present) ===',
    externalReplies.hotel || '(none isolated — check side conversations / emails in history)',
    '',
    '=== MIKI / SUPPLIER REPLY (MUST use if present) ===',
    externalReplies.miki ||
      externalReplies.supplier ||
      '(none isolated — check Miki Direct / supplier emails in history)',
    '',
    '=== OUTBOUND TO HOTEL (already sent by agent — use PAST tense) ===',
    outboundSent
      ? [
          'YES — agent already emailed the hotel.',
          outboundInfo?.hotel ? `Hotel: ${outboundInfo.hotel}` : '',
          outboundInfo?.subject ? `Subject: ${outboundInfo.subject}` : '',
          outboundInfo?.preview ? `Preview: ${outboundInfo.preview}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : 'NO — Side conversations empty / no hotel email sent. Do NOT write נשלחה בקשה למלון or ממתינים לתשובה מהמלון.',
    '',
    '=== LATEST AGENT STATUS ===',
    latestAgentStatus ||
      (agentProgressed
        ? '(progress signals found in history — read agent/internal notes carefully)'
        : '(none isolated)'),
    '',
    '=== LATEST CUSTOMER ASK ===',
    latestAsk || '(not isolated — read newest customer/chat lines in history carefully)',
    '',
    hardHint,
    '',
    reservationId
      ? `=== RESERVATION ID (Line 1 MUST be: הזמנה ${reservationId}) ===\n${reservationId}`
      : '=== RESERVATION ID ===\nNONE — do NOT invent הזמנה {ID}. Use a Hebrew case type on Line 1.',
    '',
    '=== TICKET FIELDS (secondary only) ===',
    fieldsBlock,
    '',
    '=== compiledTicketHistory (ONLY SOURCE OF TRUTH) ===',
    compiledTicketHistory || '— EMPTY: no history scraped —',
    '',
    pendingSupplierCancel.pending
      ? 'Write the Hebrew Internal note NOW. Include hotel status if any, then WAITING for supplier cancel confirmation. Do NOT close the ticket.'
      : externalReplies.hasConfirm
        ? 'Write the Hebrew Internal note NOW from the HOTEL CONFIRMATION. Do not say waiting for hotel. Do not invent availability request.'
        : externalReplies.hasHotel || externalReplies.hasMiki
          ? 'Write the Hebrew Internal note NOW using HOTEL REPLY + MIKI/SUPPLIER REPLY. Do not say waiting for hotel.'
          : outboundSent
            ? 'Write the Hebrew Internal note NOW: request already SENT to hotel. Use נשלחה בקשה למלון — never צריך לשלוח.'
            : agentProgressed
              ? 'Write the Hebrew Internal note NOW from LATEST AGENT STATUS. Do not rewind to a fresh "send to hotel" request.'
              : 'Write the Hebrew Internal note NOW from the LATEST CUSTOMER ASK. Do not reuse cancellation/refund templates unless that is literally what they asked.',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const payload = {
    model,
    messages: [
      { role: 'system', content: GROQ_SYSTEM_PROMPT },
      {
        role: 'user',
        content: userContent,
      },
    ],
    temperature: 0.1,
  };

  // Attach learned style examples (newest) — style only, facts forbidden
  // Skip on TPM-retry to keep the payload small
  if (includeFewShots) {
    try {
      const learned = await loadLearnedExamples();
      const fewShot = buildFewShotSection(learned.slice(0, MAX_FEW_SHOT_IN_PROMPT));
      if (fewShot) {
        payload.messages.splice(1, 0, { role: 'system', content: fewShot });
        console.info('[Zensnap] attached learned few-shots', {
          stored: learned.length,
          inPrompt: Math.min(learned.length, MAX_FEW_SHOT_IN_PROMPT),
        });
      }
    } catch (err) {
      console.warn('[Zensnap] failed loading learned examples', err);
    }
  }

  let response;
  try {
    console.log('[Zensnap] fetch Groq', {
      url: GROQ_URL,
      model,
      historyLen: compiledTicketHistory.length,
      fullHistoryLen: fullHistory.length,
      historyMaxChars,
      askKind: askClass.kind,
      agentProgressed,
      hasHotelReply: externalReplies.hasHotel,
      hasMikiReply: externalReplies.hasMiki,
      outboundSent,
      latestAskPreview: latestAsk.slice(0, 120),
      agentStatusPreview: latestAgentStatus.slice(0, 120),
      hotelPreview: (externalReplies.hotel || '').slice(0, 100),
      mikiPreview: (externalReplies.miki || externalReplies.supplier || '').slice(0, 100),
    });
    const groqApiKey = await resolveGroqApiKey();
    response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error('[Zensnap] Detailed Groq Error:', err);
    throw new Error(GROQ_ERROR_HE);
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    console.error('[Zensnap] Detailed Groq Error:', {
      status: response.status,
      statusText: response.statusText,
      body: bodyText,
    });
    console.error('[Zensnap] Groq response.text():', bodyText);
    const apiDetail = extractGroqErrorMessage(response.status, bodyText);
    const isTpmLimit =
      response.status === 413 ||
      response.status === 429 ||
      /tokens per minute|TPM|rate limit|Request too large/i.test(bodyText);

    // TPM / rate-limit: shrink payload + switch to smaller free-tier model
    if (allowTpmFallback && isTpmLimit) {
      console.warn(
        '[Zensnap] Groq TPM/rate limit — truncating history and retrying with',
        GROQ_FALLBACK_MODEL
      );
      // Pause so the TPM window can recover slightly
      await new Promise((r) => setTimeout(r, 2500));
      return callGroq(ticketData, {
        model: GROQ_FALLBACK_MODEL,
        historyMaxChars: GROQ_HISTORY_TPM_RETRY,
        allowTpmFallback: false,
        forceRetry,
        includeFewShots: false,
      });
    }

    // Model unavailable / deprecated: retry once with fallback model
    if (
      model === GROQ_MODEL &&
      (response.status === 400 || response.status === 404) &&
      /model|deprecat|not.?found|invalid|no longer|unavailable/i.test(bodyText)
    ) {
      console.warn('[Zensnap] primary Groq model unavailable, retrying', GROQ_FALLBACK_MODEL);
      return callGroq(ticketData, {
        model: GROQ_FALLBACK_MODEL,
        historyMaxChars,
        allowTpmFallback,
        forceRetry,
      });
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error(`Error: Groq API key invalid or blocked${apiDetail ? ` — ${apiDetail}` : ''}`);
    }
    if (response.status === 429 || response.status === 413) {
      throw new Error(
        'Groq rate limit (too many tokens/minute). Wait ~30–60s and try again — free tier is limited.' +
          (apiDetail ? ` — ${apiDetail}` : '')
      );
    }
    throw new Error(
      `Error: Groq ${response.status}${apiDetail ? ` — ${apiDetail}` : ''}`
    );
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    console.error('[Zensnap] Detailed Groq Error:', err);
    throw new Error(GROQ_ERROR_HE);
  }

  const raw = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!raw) {
    throw new Error('Groq returned an empty response');
  }

  let cleaned = ensureReservationFirstLine(raw, reservationId);
  cleaned = fixStaleFutureSend(cleaned, ticketData, fullHistory);
  cleaned = stripInventedHotelSend(cleaned, ticketData, fullHistory);
  cleaned = fixPendingSupplierCancelClose(cleaned, ticketData, fullHistory);
  cleaned = fixFalloutStillActiveTemplate(cleaned, ticketData, fullHistory, latestAsk);
  let lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const conflicts =
    summaryConflictsWithAsk(cleaned, latestAsk, ticketData) ||
    summaryConflictsWithPaymentDispute(cleaned, ticketData, fullHistory) ||
    summaryConflictsWithFalloutTemplate(cleaned, ticketData, fullHistory);
  const tooThin = lines.length < 2;

  if (conflicts || tooThin) {
    console.warn('[Zensnap] summary conflicts or too thin', {
      askKind: askClass.kind,
      summaryPreview: cleaned.slice(0, 160),
      latestAskPreview: latestAsk.slice(0, 120),
      forceRetry,
      outboundSent,
      conflicts,
      tooThin,
      hasConfirm: externalReplies.hasConfirm,
      paymentDispute: paymentConflict.hasDispute,
      falloutConflict: summaryConflictsWithFalloutTemplate(cleaned, ticketData, fullHistory),
    });

    if (conflicts && !forceRetry && !tooThin) {
      return callGroq(ticketData, {
        model,
        historyMaxChars: Math.min(historyMaxChars, 8000),
        allowTpmFallback: false,
        forceRetry: true,
        includeFewShots: false,
      });
    }

    const fallback = rebuildNoteFromTicketContext(ticketData, latestAsk, fullHistory);
    if (fallback) {
      console.warn('[Zensnap] using history/context note after conflict/thin');
      cleaned = ensureReservationFirstLine(fallback, reservationId);
      cleaned = fixStaleFutureSend(cleaned, ticketData, fullHistory);
      cleaned = stripInventedHotelSend(cleaned, ticketData, fullHistory);
      cleaned = fixPendingSupplierCancelClose(cleaned, ticketData, fullHistory);
      cleaned = fixFalloutStillActiveTemplate(cleaned, ticketData, fullHistory, latestAsk);
      lines = cleaned
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
    } else if (tooThin) {
      throw new Error(`Groq returned unexpected format: ${cleaned.slice(0, 140)}`);
    }
  }

  // Final safety net — never return unjustified fallout
  if (isGenericFalloutSummary(cleaned) && !historySupportsFalloutTemplate(ticketData, fullHistory)) {
    const rebuilt = rebuildNoteFromTicketContext(ticketData, latestAsk, fullHistory);
    if (rebuilt) {
      console.warn('[Zensnap] final fallout safety net — rebuilt from ticket context');
      cleaned = ensureReservationFirstLine(rebuilt, reservationId);
      cleaned = fixFalloutStillActiveTemplate(cleaned, ticketData, fullHistory, latestAsk);
    }
  }

  cleaned = appendNextStepsSection(cleaned, ticketData, fullHistory);

  console.info('[Zensnap] reservationId for note', reservationId || '(none)', {
    model,
    askKind: askClass.kind,
    hasHotelReply: externalReplies.hasHotel,
    hasMikiReply: externalReplies.hasMiki,
    hasConfirm: externalReplies.hasConfirm,
    outboundSent,
    latestAskPreview: latestAsk.slice(0, 120),
  });
  return cleaned;
}

function firstName(fullName) {
  const name = String(fullName || '').trim();
  if (!name) return '';
  if (/@/.test(name)) return '';
  if (/^(unknown|agent|admin|system|info|support|צוות)$/i.test(name)) return '';
  const first = name.split(/\s+/)[0].replace(/:$/, '');
  if (!first || first === 'צוות') return '';
  return first;
}

function pickAgentName(ticketData) {
  const internals = ticketData?.internalNotesContext || [];
  const actions = ticketData?.agentActions || [];
  const involved = ticketData?.agentsInvolved || [];
  const timeline = [...(ticketData?.timeline || [])].reverse();
  const candidates = [
    [...internals].reverse()[0]?.author,
    [...actions].reverse()[0]?.author,
    ...involved,
    ...timeline
      .filter(
        (e) =>
          e.type === 'internal_note' ||
          e.type === 'agent_email' ||
          e.channel === 'email/comment' ||
          e.channel === 'internal'
      )
      .map((e) => e.author),
  ];
  for (const c of candidates) {
    const n = firstName(c);
    if (n) return n;
  }
  return 'עומרי';
}

function evidenceBlob(ticketData) {
  const internals = ticketData?.internalNotesContext || [];
  const sides = ticketData?.sideConversations || [];
  const notes = internals.map((n) => n.body || '').join('\n');
  const sideText = sides
    .map((s) =>
      [
        s.subject || '',
        s.preview || '',
        s.latestMessage || '',
        ...(s.participants || []),
        ...((s.messages || []).map((m) => `${m.from || ''} ${m.body || ''}`) || []),
      ].join(' ')
    )
    .join('\n');
  const timeline = (ticketData?.timeline || [])
    .map((e) => e.summary || '')
    .join('\n');
  const fields = ticketFieldsBlob(ticketData);
  return {
    notes,
    sideText,
    fields,
    all: `${notes}\n${sideText}\n${timeline}\n${fields}\n${ticketData?.subject || ''}`,
    internals,
    sides,
  };
}

function extractVendorLabel(blob) {
  if (/intlservice|intl\s*service|אינטרל/i.test(blob)) return 'Intlservice';
  if (/expedia|אקספידיה/i.test(blob)) return 'אקספידיה';
  if (/goglobal|go.?global|גוגלובל/i.test(blob)) return 'גוגלובל';
  if (/travco/i.test(blob)) return 'Travco';
  if (/hotelbeds|hotel.?beds/i.test(blob)) return 'Hotelbeds';
  if (/booking\.com|בוקינג/i.test(blob)) return 'בוקינג';
  return 'הספק';
}

function ticketFieldsBlob(ticketData) {
  const fields = ticketData?.ticketFields || {};
  return [
    fields.summaryLine,
    fields.ticketTopic,
    fields.bookingModification,
    fields.nameModification,
    ...(fields.topicValues || []),
    ...Object.entries(fields.all || {}).map(([k, v]) => `${k}: ${v}`),
    ...Object.entries(ticketData?.customFields || {}).map(([k, v]) => `${k}: ${v}`),
  ]
    .filter(Boolean)
    .join(' | ');
}

function shortcodeFromTicketFields(ticketData) {
  const blob = ticketFieldsBlob(ticketData);
  if (!blob) return '';
  if (/name modification|name change|שינוי שם/i.test(blob)) return 'שינוי שם';
  if (/booking modification/i.test(blob) && /name/i.test(blob)) return 'שינוי שם';
  if (/upgrade|שדרוג/i.test(blob)) return 'שדרוג חדר';
  if (/late arrival|לייט/i.test(blob)) return 'לייט';
  if (/reconfirm|ריקו/i.test(blob)) return 'ריקו';
  if (/cancel|ביטול/i.test(blob) && /refund|זיכוי/i.test(blob)) return 'ביטול/זיכוי';
  if (/cancel|ביטול/i.test(blob)) return 'ביטול';
  if (/booking modification/i.test(blob)) return 'שינוי הזמנה';
  return '';
}

function isNameChangeCase(blob) {
  return /amend(?:ed|ment|ing)?|name change|guest name|correct names?|name correction|name modification|שינוי שם|שינוי השם|תיקון שם|שם האורח/i.test(
    blob
  );
}

function isSuccessfulNameAmendment(blob) {
  return /successfully amended|amended according to your request|guest name has been successfully|name has been (successfully )?amended|name (?:was |has been )?updated successfully|שינוי השם בוצע|השם (?:עודכן|שונה) בהצלחה|אישר(?:ו)? את שינוי השם|המלון (?:כבר )?אישר/i.test(
    blob
  );
}

function buildCaseAbbrev(ticketData) {
  const fromFields = shortcodeFromTicketFields(ticketData);
  if (fromFields) return fromFields;

  const { all } = evidenceBlob(ticketData);
  const blob = `${ticketData?.subject || ''} ${(ticketData?.tags || []).join(' ')} ${all} ${ticketFieldsBlob(ticketData)}`;
  if (isNameChangeCase(blob)) return 'שינוי שם';
  if (/upgrade|שדרוג|junior suite|complimentary upgrade/i.test(blob)) {
    return 'שדרוג חדר';
  }
  const lower = blob.toLowerCase();
  const bits = [];
  if (/reconfirm|reconfirmation|ריקו/.test(lower)) bits.push('ריקו');
  if (/late arrival|לייט|הגעה מאוחרת/.test(lower)) bits.push('לייט');
  if (/cancel|cancellation|ביטול/.test(lower)) bits.push('ביטול');
  if (/refund|זיכוי|החזר|no free cancellation|non-?refundable/.test(lower)) {
    bits.push('זיכוי');
  }
  if (/amend|שינוי|modify/.test(lower) && !isNameChangeCase(blob)) bits.push('שינוי');
  if (bits.includes('ביטול') && bits.includes('זיכוי')) {
    return 'ביטול/זיכוי';
  }
  return bits.length ? [...new Set(bits)].join('+') : 'כללי';
}

/**
 * Rejection ONLY when current text explicitly discusses cancel/refund rejection.
 * Never fire from unrelated tickets / vague words.
 */
function hasVendorRejection(blob) {
  if (
    !/cancel|cancellation|refund|ביטול|זיכוי|non-?refundable|no free cancellation/i.test(
      blob
    )
  ) {
    return false;
  }
  return /no free cancellation|no refund|non-?refundable|cannot (be )?cancel|unable to (cancel|refund)|unfortunately.{0,80}(cancel|refund)|rejected|מסרב לביטול|מסרב|אין אפשרות לזיכוי|אין זיכוי|לא ניתן לבטל|ביטול בחינם/i.test(
    blob
  );
}

function hasVendorStillWorking(blob) {
  return /still (working|looking|processing|handling)|working on (it|the|your|this|a)?\s*(waiver|request|case|issue)?|looking into|in progress|will (update|get back|come back|revert|advise)|get back to you(?: soon)?|as soon as (?:we have|possible)|processing your request|we are (still )?(working|checking|following)|עדיין מטפלים|יחזרו עם עדכון|מטפלים בבקשת (?:ה)?ווייבר|ווייבר מול המלון/i.test(
    blob
  );
}

function hasCallHotelDirective(blob) {
  return /להתקשר(?:\s+ישירות)?\s+למלון|להתקשר למלון|call(?:\s+the)?\s+hotel|ring(?:\s+the)?\s+hotel|phone(?:\s+the)?\s+hotel/i.test(
    blob
  );
}

function hasHotelInformedPending(blob) {
  return /informed the hotel|notified the hotel|advised the hotel|מסרנו למלון|עדכנו את המלון|passed.*hotel|arrival time/i.test(
    blob
  );
}

/**
 * History-based synthesizer — derives 4 lines from compiledTicketHistory only.
 * No canned past-ticket templates.
 */
function synthesizeFromHistory(ticketData) {
  const history = String(ticketData?.compiledTicketHistory || '').replace(/\r/g, '');
  const fieldsBlob = ticketFieldsBlob(ticketData);
  const reservationId = resolveReservationId(ticketData);
  const abbrev =
    shortcodeFromTicketFields(ticketData) ||
    (/name modification|name change|amend|שינוי שם/i.test(`${fieldsBlob}\n${history}`)
      ? 'שינוי שם'
      : /upgrade|שדרוג/i.test(history)
        ? 'שדרוג חדר'
        : /cancel|ביטול/i.test(history)
          ? 'ביטול'
          : 'כללי');

  const actor = detectLastActor(history, ticketData);
  const { status, next } = describeStatusFromHistory(history, abbrev);
  const line1 =
    reservationId && isRealReservationId(reservationId)
      ? `הזמנה ${reservationId}`
      : `${actor}:`;

  const note = [line1, abbrev, status, next].join('\n');
  console.info('[Zensnap] history synthesizer', {
    actor,
    abbrev,
    status,
    next,
    historyLen: history.length,
    line1,
  });
  return note;
}

function detectLastActor(history, ticketData) {
  const lines = history.split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (/^===|^Ticket Fields|^Subject:|^Status:|^Fields:|^Preview:|^Latest:|^Thread:/i.test(line)) {
      continue;
    }
    if (/dom-preview|dom-list|dom-panel/i.test(line)) continue;

    const labeled = line.match(
      /^(?:\[(?:CUSTOMER|AGENT_PUBLIC|INTERNAL_NOTE|side-conversation|ticket-thread)\]\s*)?([A-Za-z\u0590-\u05FF][\w\u0590-\u05FF .'-]{1,40})\s*:/
    );
    if (labeled) {
      const name = labeled[1].trim();
      if (
        !/^(participant|unknown|preview|latest|thread|vendor|side|hotel replied)$/i.test(name)
      ) {
        if (/hotel/i.test(name)) return 'Hotel';
        if (/expedia/i.test(name)) return 'Expedia';
        if (/intlservice|intl/i.test(name)) return 'Intlservice';
        if (/goglobal/i.test(name)) return 'GoGlobal';
        return firstName(name) || name.split(/\s+/)[0];
      }
    }

    if (/unfortunately|do not see a reservation|unable to make any modifications/i.test(line)) {
      return 'Hotel';
    }
    if (/successfully amended|complimentary upgrade|still working on/i.test(line)) {
      if (/expedia/i.test(history.slice(Math.max(0, history.indexOf(line) - 200), history.indexOf(line) + 50))) {
        return 'Expedia';
      }
      if (/intlservice/i.test(history)) return 'Intlservice';
    }
  }

  if (/hotel/i.test(history) && /unfortunately|do not see|unable to make/i.test(history)) {
    return 'Hotel';
  }
  if (/intlservice/i.test(history)) return 'Intlservice';
  if (/expedia/i.test(history)) return 'Expedia';
  return pickAgentName(ticketData);
}

function describeStatusFromHistory(history, abbrev) {
  const h = history;

  const customerAskBlock = (() => {
    const m = h.match(/=== LATEST CUSTOMER ASK ===\s*([\s\S]*?)(?=\n===|$)/i);
    if (m?.[1] && m[1].trim().length > 15 && !/^\(not isolated/i.test(m[1].trim())) {
      return m[1].trim().slice(0, 500);
    }
    const customerLines = h
      .split('\n')
      .filter((line) => /^\[CUSTOMER\]|^Customer:/i.test(line.trim()))
      .slice(-3)
      .join(' ');
    return customerLines.slice(0, 500);
  })();

  if (customerAskBlock && customerAskBlock.length > 20) {
    const clipped = customerAskBlock.replace(/^\[.*?\]\s*/, '').slice(0, 160);
    return {
      status: `בקשת הלקוח: ${clipped}`,
      next: 'לטפל לפי העדכון האחרון מהמלון/ספק בהתכתבות',
    };
  }

  // Reservation not found / unable to modify (current failure mode)
  if (
    /do not see a reservation|cannot find (?:the )?reservation|no reservation|unable to make any modifications|cannot make any modifications/i.test(
      h
    )
  ) {
    const nameMatch = h.match(
      /(?:named?|under|for|על שם)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?|[\u0590-\u05FF]{2,15})/i
    );
    const guest = nameMatch?.[1] ? ` על שם ${nameMatch[1]}` : '';
    return {
      status: `המלון עדכן שלא מצא את ההזמנה${guest} במערכת שלהם, וכי לא ניתן לבצע שינויים או זיכויים מהצד שלהם`,
      next: 'לבדוק מול מיקי דיירקט / הספק לפשר הבעיה',
    };
  }

  // Successful name amendment — only if history explicitly says so
  if (
    /successfully amended|guest name has been successfully|amended according to your request|שינוי השם בוצע/i.test(
      h
    )
  ) {
    const hotelOk = /המלון (?:כבר )?אישר|hotel (?:already )?approv/i.test(h);
    return {
      status: hotelOk
        ? 'הספק עדכן ששינוי השם בוצע בהצלחה בהתאם לבקשה (המלון כבר אישר)'
        : 'הספק עדכן ששינוי השם בוצע בהצלחה בהתאם לבקשה',
      next: 'לעדכן את הלקוח ולסגור טיקט',
    };
  }

  // Complimentary upgrade — only if present in THIS history
  if (/complimentary\s+upgrade|upgrade to (?:a )?junior suite/i.test(h)) {
    const room = /junior\s*suite/i.test(h) ? "ג'וניור סוויטה" : 'המבוקש';
    return {
      status: `הספק אישר שדרוג ללא עלות (complimentary upgrade) לחדר ${room}`,
      next: 'לעדכן את האורח ולסגור טיקט',
    };
  }

  // Still working / waiver — only if present
  if (/still working|working on (?:the )?waiver|will get back/i.test(h)) {
    return {
      status: 'הספק עדכן שהם עדיין מטפלים בבקשה ויחזרו עם עדכון בהקדם',
      next: 'לעקוב',
    };
  }

  // Cancel rejection — only if cancel+reject language both in THIS history
  if (
    /cancel|cancellation|refund|ביטול|זיכוי/i.test(h) &&
    /no free cancellation|no refund|unfortunately.{0,60}cancel|מסרב|אין אפשרות לזיכוי/i.test(h)
  ) {
    return {
      status: 'הספק/מלון עדכנו שאין אפשרות לביטול בחינם או זיכוי לפי המייל האחרון',
      next: 'לבדוק מול הספק/מלון את המשך הטיפול',
    };
  }

  // Extract last substantial email-like paragraph as a dynamic status (Hebrew wrap)
  const chunks = h
    .split(/\n{2,}/)
    .map((c) => c.replace(/\s+/g, ' ').trim())
    .filter((c) => c.length > 40 && !/^===/.test(c) && !/dom-preview/i.test(c));
  const last = [...chunks].reverse().find((c) =>
    /unfortunately|confirm|amend|hotel|reservation|unable|success|refund|cancel|שינוי|מלון|הזמנה/i.test(
      c
    )
  );

  if (last) {
    const clipped = last.replace(/^\[.*?\]\s*/, '').slice(0, 140);
    return {
      status: `עדכון אחרון מההתכתבות: ${clipped}`,
      next:
        abbrev === 'שינוי שם'
          ? 'לבדוק מול הספק לפשר הבעיה'
          : 'לעקוב לפי העדכון האחרון',
    };
  }

  return {
    status: 'אין מספיק טקסט חי מהמיילים — לפתוח את השיחה הצדדית ולנסות שוב',
    next: 'לרענן את הטיקט וללחוץ סיכום מחדש',
  };
}

// Keep alias used nowhere critical
function synthesizeLocalNote(ticketData) {
  return synthesizeFromHistory(ticketData);
}

/**
 * Runs inside the PAGE world so we can access CKEditor's ckeditorInstance
 * (not visible from the content-script isolated world).
 *
 * Inserts each summary line as its own <p> with RTL alignment.
 * Verifies against VISIBLE innerText — getData alone can lie when the view is empty.
 */
function writeInternalNoteInPage(value) {
  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeLines(raw) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => line.replace(/\u00a0/g, ' ').replace(/\s+$/g, ''));
  }

  function linesToHtml(lines) {
    return lines
      .map((line) => {
        const safe = escapeHtml(line);
        if (!safe) return '<p dir="rtl" style="direction:rtl;text-align:right"><br></p>';
        return `<p dir="rtl" style="direction:rtl;text-align:right">${safe}</p>`;
      })
      .join('');
  }

  function linesToPlain(lines) {
    return lines.join('\n');
  }

  function findEditable() {
    const candidates = [
      ...document.querySelectorAll('[aria-label="Internal note composer"]'),
      ...document.querySelectorAll('[aria-label*="Internal note" i]'),
      ...document.querySelectorAll('[data-test-id="omnicomposer-rich-text-ckeditor"]'),
      ...document.querySelectorAll('.ck-editor__editable[contenteditable="true"]'),
    ];

    const visible = candidates.filter((node) => {
      if (!node || !(node instanceof HTMLElement)) return false;
      const rect = node.getBoundingClientRect();
      const style = window.getComputedStyle(node);
      return (
        rect.width > 40 &&
        rect.height > 20 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        style.opacity !== '0'
      );
    });

    // Prefer focused / largest visible Internal note editable
    visible.sort((a, b) => {
      const aFocus = a.classList.contains('ck-focused') ? 1 : 0;
      const bFocus = b.classList.contains('ck-focused') ? 1 : 0;
      if (bFocus !== aFocus) return bFocus - aFocus;
      const aArea = a.getBoundingClientRect().width * a.getBoundingClientRect().height;
      const bArea = b.getBoundingClientRect().width * b.getBoundingClientRect().height;
      return bArea - aArea;
    });

    return visible[0] || candidates[0] || null;
  }

  function firstMarker(lines) {
    return lines.map((l) => l.trim()).find(Boolean) || '';
  }

  function visibleText(el) {
    return String(el?.innerText || el?.textContent || '')
      .replace(/\u00a0/g, ' ')
      .trim();
  }

  function verifyVisible(el, marker) {
    const plain = visibleText(el);
    if (!marker) return plain.length > 0;
    return plain.includes(marker);
  }

  function collapseRepeatedNote(visible, plain) {
    const v = String(visible || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const p = String(plain || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!v || !p || p.length < 20) return '';
    if (v === p) return '';
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^(?:${esc})(?:\\s*${esc})+$`);
    if (re.test(v)) return plain;
    return '';
  }

  function notifyEditorChanged(el, editor) {
    try {
      editor?.fire?.('change:data');
    } catch (_) {
      /* ignore */
    }
    // Do NOT synthesize insertFromPaste with the note body — Zendesk/CKEditor
    // will treat that as another paste and APPEND after setData already wrote.
    try {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {
      /* ignore */
    }
    try {
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (_) {
      /* ignore */
    }
  }

  function writeViaSetData(editor, lines) {
    if (!editor || typeof editor.setData !== 'function') return false;
    editor.setData(linesToHtml(lines));
    return true;
  }

  function writeViaModel(editor, lines) {
    if (!editor?.model?.change) return false;
    editor.model.change((writer) => {
      const root = editor.model.document.getRoot();
      if (!root) throw new Error('no-root');
      // Clear existing content
      for (const child of Array.from(root.getChildren())) {
        writer.remove(child);
      }
      for (const line of lines) {
        const paragraph = writer.createElement('paragraph');
        writer.append(paragraph, root);
        if (line) {
          writer.insertText(line, writer.createPositionAt(paragraph, 0));
        }
      }
    });
    // Nudge the editing view so the DOM actually paints
    try {
      editor.editing?.view?.change?.((writer) => {
        const root = editor.editing.view.document.getRoot();
        if (root) writer.setSelection(root, 'end');
      });
    } catch (_) {
      /* ignore */
    }
    return true;
  }

  function writeViaDom(el, lines) {
    if (!el) return false;
    el.focus();
    el.innerHTML = linesToHtml(lines);
    return true;
  }

  function writeViaNativePaste(el, lines) {
    if (!el) return false;
    const plain = linesToPlain(lines);
    const html = linesToHtml(lines);

    el.focus();
    el.setAttribute('dir', 'rtl');

    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (_) {
      /* ignore */
    }

    const dt = new DataTransfer();
    dt.setData('text/plain', plain);
    dt.setData('text/html', `<div dir="rtl">${html}</div>`);

    let pasteEvent;
    try {
      pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
    } catch (_) {
      pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    }
    Object.defineProperty(pasteEvent, 'clipboardData', {
      configurable: true,
      get: () => dt,
    });

    el.dispatchEvent(pasteEvent);

    // If paste was ignored, force DOM HTML as last resort
    if (!verifyVisible(el, firstMarker(lines))) {
      writeViaDom(el, lines);
    }
    return true;
  }

  const lines = normalizeLines(value).filter((line, idx, arr) => {
    // keep intentional blank lines between content, drop trailing empties
    if (line) return true;
    return idx < arr.length - 1 && arr.slice(idx + 1).some(Boolean);
  });
  if (!lines.length) return { ok: false, reason: 'empty-value' };

  const el = findEditable();
  if (!el) return { ok: false, reason: 'no-editable' };

  const editor =
    el.ckeditorInstance ||
    el.closest?.('.ck-editor')?.querySelector?.('.ck-editor__editable')
      ?.ckeditorInstance ||
    null;

  el.setAttribute('dir', 'rtl');
  try {
    el.style.direction = 'rtl';
    el.style.textAlign = 'right';
  } catch (_) {
    /* ignore */
  }

  el.click();
  el.focus();
  editor?.focus?.();
  editor?.editing?.view?.focus?.();

  const marker = firstMarker(lines);
  const plain = linesToPlain(lines);
  let method = '';

  // Always clear first so retries / events cannot stack duplicate notes.
  try {
    if (editor?.model?.change) {
      editor.model.change((writer) => {
        const root = editor.model.document.getRoot();
        if (!root) return;
        for (const child of Array.from(root.getChildren())) {
          writer.remove(child);
        }
      });
    } else if (el) {
      el.innerHTML = '';
    }
  } catch (clearError) {
    console.warn('[Zensnap] clear before write failed', clearError);
  }

  // 1) setData first — reliably updates both model and visible view in CKEditor 5
  try {
    if (editor && writeViaSetData(editor, lines)) {
      notifyEditorChanged(el, editor);
      if (verifyVisible(el, marker)) method = 'ckeditor-setData-paragraphs';
    }
  } catch (setDataError) {
    console.warn('[Zensnap] setData write failed', setDataError);
  }

  // 2) Model API + view nudge
  if (!method) {
    try {
      if (editor && writeViaModel(editor, lines)) {
        notifyEditorChanged(el, editor);
        if (verifyVisible(el, marker)) method = 'ckeditor-model-paragraphs';
      }
    } catch (modelError) {
      console.warn('[Zensnap] model write failed', modelError);
    }
  }

  // 3) Native paste / DOM fallback (select-all replace — never append)
  if (!method) {
    writeViaNativePaste(el, lines);
    notifyEditorChanged(el, editor);
    method = verifyVisible(el, marker) ? 'native-paste-paragraphs' : 'dom-innerHTML';
  }

  // Final visibility check — do NOT trust getData alone
  let ok = verifyVisible(el, marker);
  if (!ok && editor && writeViaSetData(editor, lines)) {
    notifyEditorChanged(el, editor);
    ok = verifyVisible(el, marker);
    if (ok) method = 'ckeditor-setData-retry';
  }

  // Safety: collapse accidental repeated full-note blocks
  const visible = visibleText(el);
  const deduped = collapseRepeatedNote(visible, plain);
  if (deduped && deduped !== visible && editor && typeof editor.setData === 'function') {
    editor.setData(linesToHtml(normalizeLines(deduped).filter(Boolean)));
    notifyEditorChanged(el, editor);
  }

  const preview = visibleText(el).replace(/\s+/g, ' ').trim().slice(0, 180);

  return {
    ok: verifyVisible(el, marker),
    reason: ok ? method : `${method || 'none'}-visible-verify-failed`,
    lineCount: lines.length,
    preview,
    getDataPreview: String(editor?.getData?.() || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120),
  };
}

/**
 * Read current Internal note text from PAGE world (CKEditor getData).
 */
function readInternalNoteInPage() {
  const el =
    document.querySelector('[aria-label="Internal note composer"]') ||
    document.querySelector('[aria-label*="Internal note" i]') ||
    document.querySelector('.ck-editor__editable.ck-focused') ||
    document.querySelector('.ck-editor__editable[contenteditable="true"]');

  if (!el) return { ok: false, text: '', reason: 'no-editable' };

  const editor = el.ckeditorInstance;
  let text = '';
  if (editor?.getData) {
    text = editor
      .getData()
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } else {
    text = (el.innerText || el.textContent || '').trim();
  }

  return { ok: Boolean(text), text, reason: text ? 'ok' : 'empty' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'ZSNAP_SUMMARIZE_TICKET') {
    console.info('[Zensnap] background got ZSNAP_SUMMARIZE_TICKET');
    // Keep the message channel open for the async Groq fetch
    summarizeTicket(message.ticketData)
      .then(({ summary, mode }) => {
        console.info('[Zensnap] summarizeTicket done', { mode, len: summary?.length });
        sendResponse({ ok: true, summary, mode });
      })
      .catch((error) => {
        console.error('[Zensnap] summarizeTicket failed', error);
        sendResponse({ ok: false, error: String(error?.message || error) });
      });
    return true;
  }

  if (message?.type === 'ZSNAP_SAVE_CORRECTION') {
    saveLearnedExample({
      ticketLog: message.ticketLog,
      correctedText: message.correctedText,
      ticketId: message.ticketId,
      originalSummary: message.originalSummary,
      rating: message.rating === 'bad' ? 'bad' : 'good',
    })
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({ ok: false, error: String(error?.message || error) })
      );
    return true;
  }

  if (message?.type === 'ZSNAP_RATE_SUMMARY') {
    saveSummaryRating({
      rating: message.rating,
      ticketLog: message.ticketLog,
      summaryText: message.summaryText,
      ticketId: message.ticketId,
    })
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({ ok: false, error: String(error?.message || error) })
      );
    return true;
  }

  if (message?.type === 'ZSNAP_READ_EDITOR') {
    const tabId = sender.tab?.id;
    if (tabId == null) {
      sendResponse({ ok: false, text: '', reason: 'no-tab' });
      return true;
    }

    chrome.scripting
      .executeScript({
        target: { tabId },
        world: 'MAIN',
        func: readInternalNoteInPage,
      })
      .then((results) => {
        sendResponse(results?.[0]?.result || { ok: false, text: '', reason: 'no-result' });
      })
      .catch((error) => {
        sendResponse({ ok: false, text: '', reason: String(error?.message || error) });
      });

    return true;
  }

  if (message?.type === 'ZSNAP_WRITE_EDITOR') {
    const tabId = sender.tab?.id;
    if (tabId == null) {
      sendResponse({ ok: false, reason: 'no-tab' });
      return true;
    }

    chrome.scripting
      .executeScript({
        target: { tabId },
        world: 'MAIN',
        func: writeInternalNoteInPage,
        args: [message.value],
      })
      .then((results) => {
        sendResponse(results?.[0]?.result || { ok: false, reason: 'no-result' });
      })
      .catch((error) => {
        sendResponse({ ok: false, reason: String(error?.message || error) });
      });

    return true;
  }

  if (message?.type === 'ZSNAP_OPEN_POPUP') {
    if (chrome.action?.openPopup) {
      chrome.action.openPopup().catch(() => {
        chrome.action.setBadgeText({ text: '!' });
        chrome.action.setBadgeBackgroundColor({ color: '#1eb2a6' });
        setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
      });
    } else {
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#1eb2a6' });
      setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message?.type === 'ZSNAP_GET_GROQ_KEY') {
    chrome.storage.local.get([GROQ_API_KEY_STORAGE], (result) => {
      const key = String(result[GROQ_API_KEY_STORAGE] || '').trim();
      sendResponse({ ok: true, hasKey: Boolean(key) });
    });
    return true;
  }

  if (message?.type === 'ZSNAP_SET_GROQ_KEY') {
    const key = String(message.key || '').trim();
    const patch = { [GROQ_API_KEY_STORAGE]: key };
    chrome.storage.local.set(patch, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        sendResponse({ ok: false, error: err.message });
        return;
      }
      sendResponse({ ok: true, hasKey: Boolean(key) });
    });
    return true;
  }

  if (message?.type === 'ZSNAP_GET_STATE') {
    chrome.storage.local.get(
      [
        'zensnap_model',
        'zensnap_signed_in',
        'learned_examples',
        'learning_api_url',
        'learning_sync_ok',
        'learning_sync_at',
        'learning_sync_count',
        'learning_sync_error',
      ],
      (result) => {
        sendResponse({
          model: result.zensnap_model || 'groq',
          signedIn: Boolean(result.zensnap_signed_in),
          backend: 'groq',
          learnedCount: Array.isArray(result.learned_examples)
            ? result.learned_examples.length
            : 0,
          learningApiUrl:
            result.learning_api_url || LEARNING_API_URL_DEFAULT || '',
          learningSyncOk: result.learning_sync_ok,
          learningSyncAt: result.learning_sync_at || '',
          learningSyncCount: result.learning_sync_count || 0,
          learningSyncError: result.learning_sync_error || '',
        });
      }
    );
    return true;
  }

  if (message?.type === 'ZSNAP_SET_LEARNING_URL') {
    const url = String(message.url || '')
      .trim()
      .replace(/\/$/, '');
    chrome.storage.local.set({ learning_api_url: url }, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        sendResponse({ ok: false, error: err.message });
        return;
      }
      sendResponse({ ok: true, url });
    });
    return true;
  }

  if (message?.type === 'ZSNAP_SYNC_LEARNING') {
    loadLearnedExamples({ sync: true })
      .then(async (examples) => {
        const { enabled } = await getLearningConfig();
        sendResponse({
          ok: true,
          enabled,
          count: examples.length,
          max: MAX_LEARNED_EXAMPLES,
        });
      })
      .catch((error) =>
        sendResponse({ ok: false, error: String(error?.message || error) })
      );
    return true;
  }

  return false;
});
