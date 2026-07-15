export const ZENDESK_ORIGIN = "https://arbitrip-support.zendesk.com";
export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-4-7";

// Shared corrections API (Render). Replace both values after deploy.
// TEAM_API_KEY is shown in the Render dashboard → Environment.
export const CORRECTIONS_API_BASE_URL = "https://arbitrip-corrections-api.onrender.com";
export const CORRECTIONS_API_KEY = "4+Y8GqcAUTK3QOHbfhiyEYkL520rRGinjETFkYe86Ns=";

export const DEFAULT_SETTINGS = {
  anthropicModel: DEFAULT_ANTHROPIC_MODEL,
  previewAlways: true,
  theme: "system",
  spellcheckLanguage: "auto"
};

export function normalizeTheme(theme) {
  return ["light", "dark", "system"].includes(theme) ? theme : DEFAULT_SETTINGS.theme;
}

export function normalizeSpellcheckLanguage(value) {
  return ["auto", "en", "he"].includes(value) ? value : DEFAULT_SETTINGS.spellcheckLanguage;
}

export const MONTHLY_LLM_CAP_USD = 5;

export const TEAM_CREDENTIAL = {
  "enabled": true,
  "provider": "anthropic",
  "model": DEFAULT_ANTHROPIC_MODEL,
  "kdf": "PBKDF2-SHA-256",
  "iterations": 250000,
  "salt": "fsvzufRsZP9jJLXJuKg0sw==",
  "iv": "YpNGSw0BxL6d5GsK",
  "ciphertext": "SD1hRijCN7/SrAQM2vmrjowCe2ynAbIrtIAf7REnNhZszO8sREoP8ssl3eljAgY4JdMUKnZL7NQRnFrJarKDfE4PzAC23wk9kEXb9jQJ6Gj8QnN5o1+Q5x5fGlO9K19Y0olVWD0rJ7OefWYoXj1aHx7LrgTGIJRKjR9/yQ=="
};

export const CLAUDE_MODELS = {
  opus: DEFAULT_ANTHROPIC_MODEL,
  sonnet: "claude-sonnet-4-6",
  haiku: "claude-haiku-4-5"
};

const LEGACY_ANTHROPIC_MODELS = new Set([
  "claude-3-5-haiku-latest",
  "claude-3-5-haiku-20241022",
  "claude-3-haiku-20240307",
  "claude-opus-4-1-20250805"
]);

export function normalizeAnthropicModel(model) {
  const trimmedModel = String(model || "").trim();
  if (!trimmedModel || LEGACY_ANTHROPIC_MODELS.has(trimmedModel)) {
    return DEFAULT_ANTHROPIC_MODEL;
  }

  return trimmedModel;
}

export const STYLE_GUIDE = {
  version: "2026-04-30",
  voice: ["kind", "calm", "precise", "helpful", "professional", "travel-aware"],
  preferredTerms: [
    "hotel booking",
    "hotel stay",
    "traveler",
    "guest",
    "corporate client",
    "loyalty member",
    "rate",
    "availability",
    "reservation",
    "booking confirmation",
    "cancellation policy",
    "travel dates",
    "invoice"
  ],
  preferredTermsHebrew: {
    "hotel booking": "הזמנת מלון",
    "hotel stay": "השהייה במלון",
    "traveler": "מטייל / מטיילת",
    "guest": "אורח / אורחת",
    "corporate client": "לקוח עסקי",
    "loyalty member": "חבר מועדון",
    "rate": "תעריף",
    "availability": "זמינות",
    "reservation": "הזמנה",
    "booking confirmation": "אישור הזמנה",
    "cancellation policy": "מדיניות ביטולים",
    "travel dates": "תאריכי הנסיעה",
    "stay dates": "תאריכי השהייה",
    "invoice": "חשבונית",
    "refund": "החזר כספי / זיכוי",
    "night": "לילה",
    "nights": "לילות"
  },
  avoidPhrases: [
    "no problem",
    "unfortunately",
    "ASAP",
    "you need to",
    "our system does not allow it",
    "guaranteed",
    "as per",
    "kindly do the needful",
    "please be advised"
  ],
  avoidPhrasesHebrew: [
    "אין בעיה",
    "למרבה הצער",
    "אתה חייב",
    "את חייבת",
    "המערכת שלנו לא מאפשרת",
    "מובטח",
    "הינו",
    "הינכם",
    "הנדון",
    "בנוגע אל"
  ],
  preferredPhrases: [
    "I will check this for you and update you shortly.",
    "Thank you for your patience.",
    "I understand how important this is for your trip.",
    "I am sorry for the inconvenience.",
    "I will review the booking details and get back to you with the next step.",
    "Based on the current availability...",
    "According to the cancellation policy...",
    "Your booking confirmation..."
  ],
  preferredPhrasesHebrew: [
    "אבדוק זאת עבורך ואעדכן בהקדם.",
    "תודה על הסבלנות.",
    "אנחנו מבינים עד כמה זה חשוב לטיול שלך.",
    "מתנצלים על אי הנוחות.",
    "אבדוק את פרטי ההזמנה ואחזור אליך עם הצעד הבא.",
    "על פי הזמינות הנוכחית...",
    "על פי מדיניות הביטולים...",
    "אישור ההזמנה שלך..."
  ]
};

export const RISK_MARKERS = [
  "price",
  "rate",
  "refund",
  "invoice",
  "cancellation",
  "cancel",
  "policy",
  "hotel",
  "date",
  "confirmation",
  "passport",
  "payment",
  "credit card",
  "vip",
  "complaint",
  "legal",
  "chargeback",
  "unavailable",
  "overbooked",
  "relocation",
  "compensation",
  "non refundable",
  "non-refundable",
  "מחיר",
  "תעריף",
  "החזר",
  "חשבונית",
  "ביטול",
  "מדיניות",
  "מלון",
  "תאריך",
  "אישור",
  "תשלום",
  "כרטיס אשראי",
  "תלונה",
  "פיצוי"
];
