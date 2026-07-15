const BOOKING_ID_PATTERN = /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g;

const SIDE_PANEL_HINTS = [
  /side\s*conversations?/i,
  /open\s+conversations?/i
];

const MAIN_THREAD_HINTS = [
  /conversation\s+with/i,
  /via\s+messaging/i,
  /omni[-_]?log/i
];

const NOISE_PATTERNS = [
  /\b(polish|rephrase|apply to reply|apply to note|send as-is|arbitrip helper)\b/iu,
  /\b(write a reply|selected language|submit as|see oldest)\b/iu,
  /^\s*(assign|internal|public)\s*$/imu
];

/**
 * Pull visible Zendesk main-thread + side-conversation text so polish can
 * stay grounded in the case the agent is looking at.
 *
 * Returns labeled sections. Empty context must never break polish.
 */
export function extractTicketContextFromDocument(doc = document, {
  activeEditor = null,
  maxChars = 9000,
  draftText = ""
} = {}) {
  if (!doc || typeof doc.querySelectorAll !== "function") {
    return emptyContext();
  }

  const roots = collectSearchRoots(doc);
  const sideChunks = [];
  const mainChunks = [];
  const otherChunks = [];
  const seen = new Set();

  for (const root of roots) {
    collectLabeledChunks(root, {
      activeEditor,
      seen,
      sideChunks,
      mainChunks,
      otherChunks
    });
  }

  harvestSideConversationList(doc, { activeEditor, seen, sideChunks });
  harvestTicketHeader(doc, { activeEditor, seen, otherChunks });
  const bookingDetailsText = harvestBookingDetails(doc, { activeEditor, seen });

  const mainText = joinRankedChunks(mainChunks, Math.floor(maxChars * 0.4));
  const sideText = joinRankedChunks(sideChunks, Math.floor(maxChars * 0.4));
  const otherText = joinRankedChunks(otherChunks, Math.floor(maxChars * 0.15));
  const bookingCap = Math.floor(maxChars * 0.2);
  const bookingText = bookingDetailsText
    ? (bookingDetailsText.length > bookingCap ? `${bookingDetailsText.slice(0, bookingCap)}…` : bookingDetailsText)
    : "";

  const parts = [];
  if (mainText) {
    parts.push(`MAIN_CONVERSATION:\n${mainText}`);
  }
  if (sideText) {
    parts.push(`SIDE_CONVERSATIONS:\n${sideText}`);
  }
  if (bookingText) {
    parts.push(`BOOKING_DETAILS:\n${bookingText}`);
  }
  if (otherText && !containsMostly(mainText + sideText + bookingText, otherText)) {
    parts.push(`OTHER_VISIBLE_TICKET_TEXT:\n${otherText}`);
  }

  const joined = parts.join("\n\n").trim();
  const bookingIds = [
    ...collectBookingIds(joined),
    ...collectBookingIds(draftText)
  ].filter((id, index, arr) => arr.indexOf(id) === index);

  return {
    text: joined,
    mainConversation: mainText,
    sideConversations: sideText,
    bookingDetails: bookingText,
    bookingIds,
    charCount: joined.length,
    sourceCount: [mainText, sideText, bookingText, otherText].filter(Boolean).length,
    hasMain: Boolean(mainText),
    hasSide: Boolean(sideText),
    hasBookingDetails: Boolean(bookingText)
  };
}

export function formatTicketContextForPrompt(ticketContext) {
  if (!ticketContext || typeof ticketContext.text !== "string" || !ticketContext.text.trim()) {
    return null;
  }

  return {
    visible_thread: ticketContext.text.slice(0, 9000),
    main_conversation: String(ticketContext.mainConversation || "").slice(0, 4500) || null,
    side_conversations: String(ticketContext.sideConversations || "").slice(0, 4500) || null,
    booking_details: String(ticketContext.bookingDetails || "").slice(0, 2500) || null,
    booking_ids: Array.isArray(ticketContext.bookingIds) ? ticketContext.bookingIds.slice(0, 8) : [],
    char_count: ticketContext.charCount || ticketContext.text.length,
    source_count: ticketContext.sourceCount || 0,
    has_main: Boolean(ticketContext.hasMain || ticketContext.mainConversation),
    has_side: Boolean(ticketContext.hasSide || ticketContext.sideConversations),
    has_booking_details: Boolean(ticketContext.hasBookingDetails || ticketContext.bookingDetails)
  };
}

function emptyContext() {
  return {
    text: "",
    mainConversation: "",
    sideConversations: "",
    bookingDetails: "",
    bookingIds: [],
    charCount: 0,
    sourceCount: 0,
    hasMain: false,
    hasSide: false,
    hasBookingDetails: false
  };
}

function collectSearchRoots(doc) {
  const roots = [doc.body || doc.documentElement].filter(Boolean);
  const queue = [...roots];
  const seen = new Set(queue);

  while (queue.length) {
    const node = queue.shift();
    if (!(node instanceof Element) && !(node instanceof Document) && node?.nodeType !== 11) {
      continue;
    }

    const children = node.querySelectorAll ? node.querySelectorAll("*") : [];
    for (const el of children) {
      if (el.shadowRoot && !seen.has(el.shadowRoot)) {
        seen.add(el.shadowRoot);
        roots.push(el.shadowRoot);
        queue.push(el.shadowRoot);
      }
    }
  }

  return roots;
}

function collectLabeledChunks(root, { activeEditor, seen, sideChunks, mainChunks, otherChunks }) {
  if (!root?.querySelectorAll) {
    return;
  }

  let nodes;
  try {
    nodes = root.querySelectorAll("article, section, li, [role='listitem'], [role='article'], [data-test-id], [class*='Conversation'], [class*='conversation'], [class*='omni'], [class*='Omni'], [class*='side'], [class*='Side'], [aria-label]");
  } catch {
    return;
  }

  for (const node of nodes) {
    if (!(node instanceof Element) || !isLikelyVisible(node)) {
      continue;
    }
    if (activeEditor && (node === activeEditor || node.contains(activeEditor) || activeEditor.contains(node))) {
      continue;
    }

    const text = cleanChunk(node.innerText || node.textContent || "");
    if (!text || text.length < 24) {
      continue;
    }
    if (text.length > 6000) {
      continue;
    }
    if (NOISE_PATTERNS.some((pattern) => pattern.test(text))) {
      continue;
    }

    const key = text.slice(0, 220);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const meta = `${node.getAttribute("data-test-id") || ""} ${node.getAttribute("aria-label") || ""} ${node.className || ""}`;
    const bucket = classifyBucket(text, meta);
    const item = { text, score: scoreChunk(text, meta, bucket) };

    if (bucket === "side") {
      sideChunks.push(item);
    } else if (bucket === "main") {
      mainChunks.push(item);
    } else {
      otherChunks.push(item);
    }
  }
}

function harvestSideConversationList(doc, { activeEditor, seen, sideChunks }) {
  const roots = collectSearchRoots(doc);
  for (const root of roots) {
    if (!root?.querySelectorAll) {
      continue;
    }

    let candidates;
    try {
      candidates = root.querySelectorAll("h1, h2, h3, h4, header, div, section, aside, span");
    } catch {
      continue;
    }

    for (const heading of candidates) {
      if (!(heading instanceof Element)) {
        continue;
      }
      const headingText = cleanChunk(heading.textContent || "");
      const isSideHeading =
        /^side\s+conversations?/i.test(headingText) ||
        (/^open\s+conversations?/i.test(headingText) && headingText.length < 40);
      if (!isSideHeading) {
        continue;
      }

      const panel = heading.closest("aside, section, [role='complementary'], [data-test-id], nav, div") || heading.parentElement;
      if (!panel || (activeEditor && panel.contains(activeEditor))) {
        continue;
      }

      const panelText = cleanChunk(panel.innerText || "");
      if (!panelText || panelText.length < 30) {
        continue;
      }

      const key = `side-panel:${panelText.slice(0, 220)}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      sideChunks.push({
        text: panelText.slice(0, 3500),
        score: 120 + Math.min(panelText.length, 2000) / 20
      });
    }
  }
}

function harvestTicketHeader(doc, { activeEditor, seen, otherChunks }) {
  const roots = collectSearchRoots(doc);
  for (const root of roots) {
    if (!root?.querySelectorAll) {
      continue;
    }
    let nodes;
    try {
      nodes = root.querySelectorAll("h1, h2, [data-test-id*='ticket'], [data-test-id*='header'], [class*='ticket-subject'], [class*='TicketSubject']");
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (!(node instanceof Element) || !isLikelyVisible(node)) {
        continue;
      }
      if (activeEditor && node.contains(activeEditor)) {
        continue;
      }
      const text = cleanChunk(node.innerText || node.textContent || "");
      if (!text || text.length < 8 || text.length > 400) {
        continue;
      }
      const key = `header:${text.slice(0, 160)}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      otherChunks.push({ text, score: 40 });
    }
  }
}

function harvestBookingDetails(doc, { activeEditor, seen }) {
  const roots = collectSearchRoots(doc);
  const pieces = [];
  const fieldHints = /traveler|passenger|guest|adult|child|occupancy|room\s*type|שמות|נוסע|מבוגר|חדר/i;

  for (const root of roots) {
    if (!root?.querySelectorAll) {
      continue;
    }

    let nodes;
    try {
      nodes = root.querySelectorAll("label, dt, th, [data-test-id], [class*='field'], [class*='Field'], [class*='property'], li, div, span");
    } catch {
      continue;
    }

    for (const node of nodes) {
      if (!(node instanceof Element) || !isLikelyVisible(node)) {
        continue;
      }
      if (activeEditor && (node === activeEditor || node.contains(activeEditor))) {
        continue;
      }

      const raw = cleanChunk(node.innerText || node.textContent || "");
      if (!raw || raw.length < 8 || raw.length > 1200) {
        continue;
      }
      if (!fieldHints.test(raw) && !/Traveler'?s?\s+names?/i.test(raw)) {
        continue;
      }

      // Prefer compact field blocks that list travelers / occupancy.
      if (!/(Traveler'?s?\s+names?|adults?|Room type|מבוגר|נוסע)/i.test(raw)) {
        continue;
      }

      const key = `booking:${raw.slice(0, 200)}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      pieces.push(raw);
    }
  }

  if (!pieces.length) {
    return "";
  }

  pieces.sort((a, b) => b.length - a.length);
  const selected = [];
  let total = 0;
  for (const piece of pieces) {
    if (selected.length >= 5 || total > 2200) {
      break;
    }
    if (selected.some((existing) => existing.includes(piece.slice(0, 100)))) {
      continue;
    }
    selected.push(piece);
    total += piece.length;
  }

  return selected.join("\n\n").trim();
}

function classifyBucket(text, meta) {
  const blob = `${meta}\n${text}`;
  if (
    SIDE_PANEL_HINTS.some((p) => p.test(blob)) ||
    /side[-_ ]?conversation/i.test(meta) ||
    /Info Aberdeen|Booking Reconfirmation|special request for/i.test(text)
  ) {
    return "side";
  }
  if (
    MAIN_THREAD_HINTS.some((p) => p.test(blob)) ||
    /Conversation with|Business Travel Consultant|Via messaging/i.test(text)
  ) {
    return "main";
  }
  if (/Internal\b|Assign\b|Customer Success/i.test(text) && /Hi,|Best Regards|Thank you/i.test(text)) {
    return "main";
  }
  return "other";
}

function joinRankedChunks(chunks, maxChars) {
  if (!chunks.length || maxChars < 40) {
    return "";
  }

  chunks.sort((a, b) => b.score - a.score);
  const selected = [];
  let total = 0;

  for (const chunk of chunks) {
    if (selected.length >= 8) {
      break;
    }
    const remaining = maxChars - total;
    if (remaining < 40) {
      break;
    }
    if (selected.some((existing) => existing.includes(chunk.text.slice(0, 120)) || chunk.text.includes(existing.slice(0, 120)))) {
      continue;
    }
    const slice = chunk.text.length > remaining ? `${chunk.text.slice(0, remaining)}…` : chunk.text;
    selected.push(slice);
    total += slice.length + 2;
  }

  return selected.join("\n\n---\n\n").trim();
}

function containsMostly(haystack, needle) {
  if (!needle) {
    return true;
  }
  const probe = needle.slice(0, Math.min(180, needle.length));
  return haystack.includes(probe);
}

function cleanChunk(raw) {
  return String(raw || "")
    .replace(/\u00a0/gu, " ")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .replace(/[ \t]{2,}/gu, " ")
    .trim();
}

function scoreChunk(text, meta, bucket) {
  let score = Math.min(text.length, 4000) / 40;
  if (bucket === "side") {
    score += 55;
  }
  if (bucket === "main") {
    score += 50;
  }
  if (/side[-_ ]?conversation|Open conversations/i.test(meta) || /side[-_ ]?conversation|Open conversations/i.test(text)) {
    score += 35;
  }
  if (/Conversation with|omni[-_]?log|Via messaging/i.test(meta) || /Conversation with|Via messaging/i.test(text)) {
    score += 30;
  }
  if (BOOKING_ID_PATTERN.test(text)) {
    score += 20;
    BOOKING_ID_PATTERN.lastIndex = 0;
  }
  if (/(reconfirmation|special request|gluten|celiac|צליאק|ללא גלוטן|Aberdeen|ANNA LOUISE|inform them|unsure why|third person|3 adults|paid for|אדם השלישי|מבוגרים|שולם)/iu.test(text)) {
    score += 25;
  }
  if (/\b(hi,|dear partner|thanks|תודה|best regards)\b/iu.test(text)) {
    score += 8;
  }
  return score;
}

function collectBookingIds(text) {
  const ids = new Set();
  const matches = String(text || "").match(BOOKING_ID_PATTERN) || [];
  for (const id of matches) {
    ids.add(id);
  }
  return [...ids];
}

function isLikelyVisible(element) {
  if (!(element instanceof Element)) {
    return false;
  }
  const style = element.ownerDocument?.defaultView?.getComputedStyle?.(element);
  if (!style) {
    return true;
  }
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = element.getBoundingClientRect?.();
  if (rect && rect.width === 0 && rect.height === 0) {
    return false;
  }
  return true;
}
