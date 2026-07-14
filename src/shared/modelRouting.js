import { CLAUDE_MODELS } from "./config.js";

export const MODEL_ROUTING_THRESHOLDS = {
  haikuMaxWords: 120,
  sonnetMaxWords: 380,
  opusRiskFlagCount: 4
};

export function selectClaudeModelForDraft(analysis) {
  const words = analysis?.words || 0;
  const riskFlagCount = analysis?.riskFlags?.length || 0;

  if (
    words > MODEL_ROUTING_THRESHOLDS.sonnetMaxWords ||
    riskFlagCount >= MODEL_ROUTING_THRESHOLDS.opusRiskFlagCount
  ) {
    return {
      model: CLAUDE_MODELS.opus,
      tier: "opus",
      reason: "Extreme length or risk complexity."
    };
  }

  if (words > MODEL_ROUTING_THRESHOLDS.haikuMaxWords) {
    return {
      model: CLAUDE_MODELS.sonnet,
      tier: "sonnet",
      reason: "Long customer-facing reply."
    };
  }

  return {
    model: CLAUDE_MODELS.haiku,
    tier: "haiku",
    reason: "Short or standard customer-facing reply."
  };
}
