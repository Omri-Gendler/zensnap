export const INTERNAL_NOTE_PATTERNS = [
  /\binternal\s+(note|comment|reply)\b/u,
  /\bprivate\s+(note|comment)\b/u,
  /\bside\s+conversation\b/u,
  /\bnote\s+editor\b/u,
  /\binternal[_-]?note\b/u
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

export function classifyComposerContext(contextText, pathname) {
  const context = normalizeContext(contextText);

  if (INTERNAL_NOTE_PATTERNS.some((pattern) => pattern.test(context))) {
    return {
      isPublicReply: false,
      reason: "Internal note signal found."
    };
  }

  if (PUBLIC_REPLY_PATTERNS.some((pattern) => pattern.test(context))) {
    return {
      isPublicReply: true,
      reason: "Public reply signal found."
    };
  }

  if (pathname.includes("/tickets/") && COMPOSER_FALLBACK_PATTERNS.some((pattern) => pattern.test(context))) {
    return {
      isPublicReply: true,
      reason: "Ticket composer fallback."
    };
  }

  return {
    isPublicReply: false,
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
