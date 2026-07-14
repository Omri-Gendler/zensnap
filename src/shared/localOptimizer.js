import { findRiskFlags } from "./risk.js";

const LOCAL_REWRITES = new Map([
  ["ok", "Of course, I will take care of this for you."],
  ["okay", "Of course, I will take care of this for you."],
  ["done", "This has been taken care of. Please let me know if there is anything else I can help with."],
  ["checking", "I am checking this now and will update you shortly."],
  ["checking now", "I am checking this now and will update you shortly."],
  ["sent", "I have sent this to you now. Please let me know if you do not receive it."],
  ["fixed", "This has been resolved. Please let me know if anything still looks incorrect."],
  ["sorry", "I am sorry for the inconvenience. I will do my best to help resolve this quickly."],
  ["wait", "Thank you for your patience. I am checking this for you now."],
  ["wait please", "Thank you for your patience. I am checking this for you now."],
  ["will update", "I will update you as soon as I have more information."],
  ["need details", "Could you please send the relevant details so I can check this for you?"],
  ["please send details", "Could you please send the relevant details so I can check this for you?"],
  ["not possible", "I am sorry, but this is not available based on the current details. I can help check the next best option."],
  ["cant", "I am sorry, but I am not able to confirm this based on the current details. I can help check the next best option."],
  ["can't", "I am sorry, but I am not able to confirm this based on the current details. I can help check the next best option."],
  ["cannot", "I am sorry, but I am not able to confirm this based on the current details. I can help check the next best option."],
  ["thanks", "Thank you. I will be happy to help."],
  ["thank you", "Thank you. I will be happy to help."],
  ["confirmed", "This is confirmed. Please let me know if you need anything else."],
  ["cancelled", "This has been cancelled. Please let me know if you need anything else."],
  ["canceled", "This has been cancelled. Please let me know if you need anything else."],
  ["בסדר", "בשמחה, אטפל בזה עבורך."],
  ["אוקיי", "בשמחה, אטפל בזה עבורך."],
  ["טופל", "הנושא טופל. אשמח לעזור בכל דבר נוסף."],
  ["בודק", "הנושא בבדיקה כעת ואעדכן בהקדם."],
  ["בודקת", "הנושא בבדיקה כעת ואעדכן בהקדם."],
  ["בודק עכשיו", "הנושא בבדיקה כעת ואעדכן בהקדם."],
  ["בודקת עכשיו", "הנושא בבדיקה כעת ואעדכן בהקדם."],
  ["נשלח", "הפרטים נשלחו כעת. אשמח לעזור אם יש צורך במשהו נוסף."],
  ["תוקן", "הנושא תוקן. אשמח לעזור אם משהו עדיין נראה לא תקין."],
  ["סליחה", "מתנצלים על אי הנוחות ונעשה כמיטב יכולתנו לעזור."],
  ["רגע", "תודה על הסבלנות. הנושא בבדיקה כעת."],
  ["רגע בבקשה", "תודה על הסבלנות. הנושא בבדיקה כעת."],
  ["אעדכן", "אעדכן בהקדם כשיהיה לי מידע נוסף."],
  ["צריך פרטים", "אשמח לקבל את הפרטים הרלוונטיים כדי שאוכל לבדוק זאת."],
  ["נא לשלוח פרטים", "אשמח לקבל את הפרטים הרלוונטיים כדי שאוכל לבדוק זאת."],
  ["תודה", "תודה, אשמח לעזור."],
  ["תודה רבה", "תודה, אשמח לעזור."],
  ["מאושר", "הנושא מאושר. אשמח לעזור בכל דבר נוסף."],
  ["on it", "I am on this now and will update you shortly."],
  ["working on it", "I am working on this now and will update you shortly."],
  ["looking", "I am looking into this for you now."],
  ["looking into it", "I am looking into this for you now."],
  ["one moment", "One moment please — I am checking this for you now."],
  ["one sec", "One moment please — I am checking this for you now."],
  ["please hold", "Thank you for your patience. I am checking this for you now."],
  ["got it", "Got it, thank you. I will take care of this for you."],
  ["received", "I have received your message. I will get back to you shortly."],
  ["noted", "Noted, thank you. I will follow up shortly."],
  ["sure", "Of course, I will be happy to help."],
  ["of course", "Of course, I will be happy to help."],
  ["my pleasure", "It is my pleasure to help."],
  ["welcome", "You are very welcome."],
  ["please confirm", "Could you please confirm so I can proceed?"],
  ["please advise", "Could you please advise so I can proceed?"],
  ["any update", "I am checking the latest update and will get back to you shortly."],
  ["no update", "There is no new update yet. I will let you know as soon as I hear back."],
  ["all good", "Everything looks good on our side. Please let me know if anything else comes up."],
  ["all set", "Everything is set. Please let me know if anything else comes up."],
  ["have a great day", "Thank you, and have a great day."],
  ["have a nice day", "Thank you, and have a nice day."],
  ["take care", "Take care, and please let me know if you need anything else."],
  ["best regards", "Best regards, and please let me know if you need anything else."],
  ["שלום", "שלום, אשמח לעזור."],
  ["טיפלתי", "טיפלתי בנושא. אשמח לעזור בכל דבר נוסף."],
  ["מטפל בזה", "אני מטפל בזה כעת ואעדכן בהקדם."],
  ["מטפלת בזה", "אני מטפלת בזה כעת ואעדכן בהקדם."],
  ["רגע אחד", "רגע אחד, הנושא בבדיקה כעת."],
  ["קיבלתי", "קיבלתי את ההודעה ואחזור אליך בהקדם."],
  ["יום נעים", "תודה ויום נעים."],
  ["יום טוב", "תודה ויום טוב."],
  ["בוקר טוב", "בוקר טוב, אשמח לעזור."],
  ["ערב טוב", "ערב טוב, אשמח לעזור."],
  ["אין בעיה", "בשמחה, אטפל בזה עבורך."],
  ["בשמחה", "בשמחה, אטפל בזה עבורך."],
  ["עדכון", "אעדכן בהקדם כשיהיה מידע נוסף."],
  ["אין עדכון", "אין עדכון חדש בשלב זה. אעדכן ברגע שיהיה מידע."]
]);

const CURRENCY_OR_NUMBER = /[$€£₪¥]|\b\d+([.,]\d+)?\b/u;
const EMAIL_LIKE = /\b\S+@\S+\.\S+\b/u;
const HEBREW_LETTER = /[\u0590-\u05ff]/u;
const LATIN_LETTER = /[a-z]/iu;
const UNSUPPORTED_LETTER = /[^\W\d_a-z\u0590-\u05ff]/iu;

export function normalizeDraft(text) {
  return text.trim().replace(/\s+/g, " ");
}

const TRIM_PUNCTUATION = /^[\s"'`׳״“”‘’()[\]«»-]+|[\s"'`׳״“”‘’()[\]«».,!?…؟،;:-]+$/gu;

function lookupKey(normalized) {
  return normalized.toLowerCase().replace(TRIM_PUNCTUATION, "").trim();
}

export const LOCAL_OPTIMIZER_MAX_WORDS = 18;

export function tryLocalOptimize(text, riskMarkers) {
  const normalized = normalizeDraft(text);
  const key = lookupKey(normalized);
  const wordCount = normalized ? normalized.split(/\s+/u).length : 0;

  if (!normalized || wordCount > LOCAL_OPTIMIZER_MAX_WORDS) {
    return null;
  }

  if (
    CURRENCY_OR_NUMBER.test(normalized) ||
    EMAIL_LIKE.test(normalized) ||
    UNSUPPORTED_LETTER.test(normalized) ||
    isMixedEnglishHebrew(normalized)
  ) {
    return null;
  }

  if (findRiskFlags(key, riskMarkers).length > 0) {
    return null;
  }

  const rewritten = LOCAL_REWRITES.get(key);
  if (!rewritten) {
    return null;
  }

  return {
    rewrittenText: rewritten,
    confidence: "high",
    riskFlags: [],
    changedFactWarning: false,
    language: HEBREW_LETTER.test(normalized) ? "hebrew" : "english",
    summary: HEBREW_LETTER.test(normalized)
      ? "Handled locally as a short, low-risk Hebrew reply."
      : "Handled locally as a short, low-risk English reply.",
    usedLlm: false,
    provider: "local"
  };
}

export function getLocalRewriteCount() {
  return LOCAL_REWRITES.size;
}

// Safe, conservative cleanup used when LLM polish is unavailable (cap reached
// or provider not connected). It only normalizes whitespace and adds a
// trailing terminator if missing — never paraphrases, never alters numbers,
// emails, money, or risk-marker phrasing.
export function degradeLocally(text) {
  const original = String(text || "");
  if (!original.trim()) {
    return null;
  }

  const collapsedWhitespace = original
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .replace(/[ \t]{2,}/gu, " ")
    .replace(/[ \t]+$/gu, "")
    .trim();

  const language = HEBREW_LETTER.test(collapsedWhitespace) ? "hebrew" : "english";
  const lastChar = collapsedWhitespace.slice(-1);
  const needsTerminator = collapsedWhitespace.length > 0 && !/[.!?…׃׳״]/u.test(lastChar);
  const rewritten = needsTerminator ? `${collapsedWhitespace}.` : collapsedWhitespace;

  if (rewritten === original) {
    return null;
  }

  return {
    rewrittenText: rewritten,
    confidence: "low",
    riskFlags: [],
    changedFactWarning: false,
    language,
    summary: language === "hebrew"
      ? "ניקוי בסיסי בלבד — הליטוש המתקדם אינו זמין כעת."
      : "Basic cleanup only — advanced polish is unavailable right now.",
    usedLlm: false,
    provider: "local-degraded",
    degraded: true
  };
}

function isMixedEnglishHebrew(text) {
  return HEBREW_LETTER.test(text) && LATIN_LETTER.test(text);
}
