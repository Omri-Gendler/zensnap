const HEBREW_LETTER = /[\u0590-\u05ff]/u;
const HEBREW_WORD_BOUNDARY = "[^\\u0590-\\u05ff]";

const FEMININE_ADDRESSEE_WORDS = [
  "פני",
  "תראי",
  "ראי",
  "שלחי",
  "בדקי",
  "עדכני",
  "אשרי",
  "צרפי",
  "מלאי",
  "בחרי",
  "היכנסי",
  "נסי",
  "תוכלי",
  "תרצי",
  "תהיי",
  "תקבלי"
];

const MASCULINE_ADDRESSEE_WORDS = [
  "פנה",
  "תראה",
  "ראה",
  "שלח",
  "בדוק",
  "עדכן",
  "אשר",
  "צרף",
  "מלא",
  "בחר",
  "היכנס",
  "נסה",
  "תוכל",
  "תרצה",
  "תהיה",
  "תקבל"
];

const FEMININE_ADDRESSEE_PATTERNS = FEMININE_ADDRESSEE_WORDS.map(createHebrewWordPattern);
const MASCULINE_ADDRESSEE_PATTERNS = MASCULINE_ADDRESSEE_WORDS.map(createHebrewWordPattern);

export function inferHebrewAddresseeGender(text) {
  const normalized = normalizeHebrewText(text);

  if (!HEBREW_LETTER.test(normalized)) {
    return "not_hebrew";
  }

  const feminineCount = countMatches(normalized, FEMININE_ADDRESSEE_PATTERNS);
  const masculineCount = countMatches(normalized, MASCULINE_ADDRESSEE_PATTERNS);

  if (feminineCount > 0 && masculineCount === 0) {
    return "feminine";
  }

  if (masculineCount > 0 && feminineCount === 0) {
    return "masculine";
  }

  if (feminineCount > 0 && masculineCount > 0) {
    return "mixed";
  }

  return "unknown";
}

// What the addressee-gender toggle in the preview should default to, given a
// fresh draft. Returns the inferred gender for the toggle UI plus whether the
// toggle should be visible at all.
//
// The toggle is only meaningful for Hebrew text. For non-Hebrew drafts, the
// caller should hide the control entirely.
export function inferHebrewAddresseeToggle(text) {
  const inferred = inferHebrewAddresseeGender(text);

  if (inferred === "not_hebrew") {
    return {
      visible: false,
      detected: inferred,
      defaultValue: "neutral"
    };
  }

  if (inferred === "feminine") {
    return { visible: true, detected: inferred, defaultValue: "feminine" };
  }

  if (inferred === "masculine") {
    return { visible: true, detected: inferred, defaultValue: "masculine" };
  }

  // Hebrew text but the detector cannot decide (`unknown` because there are
  // no addressee verbs at all, or `mixed` because both forms appear). The
  // safe default is neutral phrasing; the agent can override.
  return { visible: true, detected: inferred, defaultValue: "neutral" };
}

export function detectHebrewAddresseeGenderChange(originalText, rewrittenText) {
  const originalGender = inferHebrewAddresseeGender(originalText);
  const rewrittenGender = inferHebrewAddresseeGender(rewrittenText);

  if (!["feminine", "masculine"].includes(originalGender)) {
    return {
      changed: false,
      originalGender,
      rewrittenGender
    };
  }

  return {
    changed: rewrittenGender !== "unknown" && rewrittenGender !== originalGender,
    originalGender,
    rewrittenGender
  };
}

function createHebrewWordPattern(word) {
  return new RegExp(`(^|${HEBREW_WORD_BOUNDARY})${word}($|${HEBREW_WORD_BOUNDARY})`, "gu");
}

function countMatches(text, patterns) {
  return patterns.reduce((total, pattern) => total + Array.from(text.matchAll(pattern)).length, 0);
}

function normalizeHebrewText(text) {
  return String(text || "")
    .replace(/[־–—-]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}
