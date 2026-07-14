import { normalizeDraft } from "./localOptimizer.js";
import { findRiskFlags } from "./risk.js";

export function analyzeDraft(text, riskMarkers) {
  const normalized = normalizeDraft(text);
  const words = normalized ? normalized.split(/\s+/u).length : 0;
  const riskFlags = findRiskFlags(normalized, riskMarkers);

  let level = "optional";
  let label = "Optional";
  let reason = "Short, low-risk draft.";

  if (riskFlags.length > 0 || words > 60) {
    level = "strongly_suggested";
    label = "Strongly suggested";
    reason = riskFlags.length > 0
      ? "Contains booking, policy, payment, or customer-risk terms."
      : "Long customer-facing draft.";
  } else if (words > 12) {
    level = "suggested";
    label = "Suggested";
    reason = "Medium-length customer-facing draft.";
  }

  return {
    normalized,
    words,
    riskFlags,
    level,
    label,
    reason
  };
}
