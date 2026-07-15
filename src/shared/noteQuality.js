const VAGUE_HE_REQUEST = /נשלחה\s+בקשה\s+למלון/u;
const VAGUE_HE_WAITING = /ממתינים\s+לתשובה(\s+מהמלון)?/u;
const VAGUE_EN_REQUEST = /\b(request|a request)\s+(was\s+)?sent\s+to\s+(the\s+)?hotel\b/i;
const VAGUE_EN_WAITING = /\bwaiting\s+for\s+(a\s+)?(reply|response)\b/i;

/**
 * True when a note reports "request sent / waiting" without naming WHAT was asked.
 * "נשלחה בקשה למלון לגבי ארוחת בוקר ללא גלוטן" is specific enough (fails the
 * adjacent-subject check only when nothing follows the hotel mention).
 */
export function isVagueInternalNote(text) {
  const normalized = String(text || "").replace(/\s+/gu, " ").trim();
  if (!normalized) {
    return false;
  }

  const hasVagueHe = VAGUE_HE_REQUEST.test(normalized);
  const hasVagueEn = VAGUE_EN_REQUEST.test(normalized);
  if (!hasVagueHe && !hasVagueEn) {
    return false;
  }

  // Specific if the vague line continues with a subject marker + content.
  if (hasVagueHe) {
    const withSubject = /נשלחה\s+בקשה\s+למלון\s+(לגבי|בנוגע|על|בעניין|לאישור|לבירור)\s+\S+/u.test(normalized);
    if (withSubject) {
      return false;
    }
  }

  if (hasVagueEn) {
    const withSubject = /\bsent\s+to\s+(the\s+)?hotel\s+(about|regarding|re|for)\s+\S+/i.test(normalized);
    if (withSubject) {
      return false;
    }
  }

  // Still vague if waiting line is the only other status and nothing else names a topic.
  const hasWaiting = VAGUE_HE_WAITING.test(normalized) || VAGUE_EN_WAITING.test(normalized);
  const topicHints = /(gluten|celiac|צליאק|ללא גלוטן|ארוחת בוקר|reconfirm|special request|בקשה מיוחדת|אישור הזמנה|ביטול|החזר|extra bed|villa|Aberdeen|ANNA|PETE)/iu;
  if (hasWaiting && !topicHints.test(normalized)) {
    return true;
  }

  // Bare "request sent to hotel" with optional booking ids only.
  const withoutIds = normalized
    .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, " ")
    .replace(/הזמנה/gu, " ")
    .replace(/[+\d]/g, " ")
    .replace(/\s+/gu, " ")
    .trim();

  return /^(נשלחה בקשה למלון|request sent to (the )?hotel)( ממתינים לתשובה( מהמלון)?| waiting for (a )?(reply|response).*)?$/iu.test(withoutIds)
    || (hasVagueHe && !topicHints.test(normalized));
}

export function hasUsableTicketContext(ticketContext) {
  const text = String(ticketContext?.text || ticketContext?.mainConversation || ticketContext?.sideConversations || "").trim();
  if (text.length < 40) {
    return false;
  }
  // Prefer real conversational signal over chrome-only UI chrome.
  return /(hi|thanks|dear|booking|hotel|request|reconfirm|special|gluten|celiac|הזמנה|מלון|בקשה|תודה)/iu.test(text);
}
