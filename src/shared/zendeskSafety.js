export const INTERNAL_NOTE_PATTERNS = [
  /\binternal\s+(note|comment|reply)\b/u,
  /\bprivate\s+(note|comment)\b/u,
  /\bnote\s+editor\b/u,
  /\binternal[_-]?note\b/u,
  /\bהערה\s+פנימית\b/u
];

export const SIDE_CONVERSATION_PATTERNS = [
  /\bside\s+conversation\b/u,
  /\bside[_-]?conversation\b/u
];

export const PUBLIC_REPLY_PATTERNS = [
  /\bpublic\s+(reply|comment)\b/u,
  /\breply\s+to\s+(customer|requester|user)\b/u,
  /\bcustomer\s+reply\b/u,
  /\bemail\s+reply\b/u,
  /\bchannel\s*:\s*email\b/u,
  /\brequester\b/u
];

export const COMPOSER_FALLBACK_PATTERNS = [
  /\bcomposer\b/u,
  /\bcomment\s+editor\b/u,
  /\brich\s+text\s+editor\b/u,
  /\btextbox\b/u,
  /\breply\s+editor\b/u
];

/**
 * Classify the focused Zendesk composer.
 * Returns kind: public_reply | internal_note | side_conversation | unsupported
 */
export function classifyComposerContext(contextText, pathname) {
  const context = normalizeContext(contextText);

  if (INTERNAL_NOTE_PATTERNS.some((pattern) => pattern.test(context))) {
    return {
      kind: "internal_note",
      isPublicReply: false,
      isSupported: true,
      reason: "Internal note signal found."
    };
  }

  if (SIDE_CONVERSATION_PATTERNS.some((pattern) => pattern.test(context))) {
    return {
      kind: "side_conversation",
      isPublicReply: false,
      isSupported: true,
      reason: "Side conversation signal found."
    };
  }

  if (PUBLIC_REPLY_PATTERNS.some((pattern) => pattern.test(context))) {
    return {
      kind: "public_reply",
      isPublicReply: true,
      isSupported: true,
      reason: "Public reply signal found."
    };
  }

  if (pathname.includes("/tickets/") && COMPOSER_FALLBACK_PATTERNS.some((pattern) => pattern.test(context))) {
    return {
      kind: "public_reply",
      isPublicReply: true,
      isSupported: true,
      reason: "Ticket composer fallback."
    };
  }

  return {
    kind: "unsupported",
    isPublicReply: false,
    isSupported: false,
    reason: "Not a ticket editor."
  };
}

function normalizeContext(contextText) {
  return String(contextText || "")
    .toLowerCase()
    .replace(/[_-]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}
