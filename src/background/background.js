import { RISK_MARKERS, TEAM_CREDENTIAL } from "../shared/config.js";
import {
  buildAnthropicMessagesBody,
  callAnthropicMessages,
  extractAnthropicText
} from "../shared/anthropicClient.js";
import { decryptTeamCredential } from "../shared/encryptedCredential.js";
import { fetchRecentCorrections, saveCorrection } from "../shared/correctionsClient.js";
import { detectHebrewAddresseeGenderChange } from "../shared/hebrewGender.js";
import { degradeLocally, tryLocalOptimize } from "../shared/localOptimizer.js";
import { selectClaudeModelForDraft } from "../shared/modelRouting.js";
import { analyzeDraft } from "../shared/recommendation.js";
import { getOperatorRegion } from "../shared/operatorRegion.js";
import { buildRewritePrompt, parseProviderJson, temperatureForMode } from "../shared/prompt.js";
import { hasUsableTicketContext, isVagueInternalNote } from "../shared/noteQuality.js";
import { validateAnthropicCredential } from "../shared/providerValidation.js";
import {
  clearSessionCredential,
  getMonthlyUsage,
  getSessionCredentials,
  getSettings,
  recordUsage,
  releaseLlmBudget,
  reserveLlmBudget,
  saveSessionCredential
} from "../shared/storage.js";

let llmCallChain = Promise.resolve();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "ANALYZE_DRAFT") {
    sendResponse({ ok: true, analysis: analyzeDraft(message.text || "", RISK_MARKERS) });
    return false;
  }

  if (message?.type === "OPTIMIZE_DRAFT") {
    llmCallChain = llmCallChain.then(
      () => optimizeDraft(message)
        .then((result) => sendResponse({ ok: true, result }))
        .catch((error) => sendResponse({ ok: false, error: error.message || "Optimization failed." }))
    );
    return true;
  }

  if (message?.type === "UNLOCK_TEAM_CREDENTIAL") {
    unlockTeamCredential(message.password)
      .then(async (result) => {
        sendResponse({ ok: result.ok, message: result.message });
        if (result.ok) {
          await broadcastProviderStatus();
        }
      })
      .catch((error) => sendResponse({ ok: false, message: error.message || "Unlock failed." }));
    return true;
  }

  if (message?.type === "LOCK_TEAM_CREDENTIAL") {
    clearSessionCredential("anthropic")
      .then(async () => {
        sendResponse({ ok: true, message: "Team credential locked." });
        await broadcastProviderStatus();
      })
      .catch((error) => sendResponse({ ok: false, message: error.message || "Lock failed." }));
    return true;
  }

  if (message?.type === "GET_PROVIDER_STATUS") {
    getProviderStatus()
      .then((providerStatus) => sendResponse({ ok: true, providerStatus }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "Provider status failed." }));
    return true;
  }

  if (message?.type === "OPEN_OPTIONS") {
    if (message.from) {
      // Open the options page directly with a query param so the page can
      // recognize it was launched from a specific surface (e.g. the widget's
      // "Account signed out" CTA). Falls back to the normal openOptionsPage
      // call if anything goes wrong.
      const url = chrome.runtime.getURL(`src/options/options.html?from=${encodeURIComponent(message.from)}`);
      chrome.tabs.create({ url }).catch(() => chrome.runtime.openOptionsPage());
    } else {
      chrome.runtime.openOptionsPage();
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "GET_SETTINGS") {
    getSettings()
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "Settings failed." }));
    return true;
  }

  if (message?.type === "GET_OPERATOR_REGION") {
    getOperatorRegion()
      .then((operatorRegion) => sendResponse({ ok: true, operatorRegion }))
      .catch(() => sendResponse({ ok: true, operatorRegion: { region: "unknown", confidence: "unknown", source: "error" } }));
    return true;
  }

  if (message?.type === "SAVE_CORRECTION") {
    saveCorrection({
      originalDraft: message.originalDraft,
      aiSuggestion: message.aiSuggestion,
      humanCorrection: message.humanCorrection,
      language: message.language,
      operatorLabel: message.operatorLabel
    })
      .then((result) => sendResponse({ ok: Boolean(result?.ok), result }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "Save correction failed." }));
    return true;
  }

  return false;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "optimize-reply") {
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: "COMMAND_OPTIMIZE_ACTIVE" });
  }
});

async function optimizeDraft({
  text,
  mode = "optimize",
  previousRewrittenText,
  addresseeGenderOverride,
  ticketContext = null,
  composerKind = "public_reply"
}) {
  const analysis = analyzeDraft(text || "", RISK_MARKERS);
  const kind = composerKind || "public_reply";
  const isNoteLike = kind === "internal_note" || kind === "side_conversation" || mode === "suggest_note";
  const hasTicketContext = hasUsableTicketContext(ticketContext);
  const draftIsVagueNote = isVagueInternalNote(text || "");

  if (isNoteLike && !hasTicketContext && (mode === "suggest_note" || draftIsVagueNote || !String(text || "").trim())) {
    const error = new Error(
      "No usable ticket context. Open the side conversation (and main thread), then use Suggest note / Polish again so we can name which request was sent."
    );
    error.code = "CONTEXT_REQUIRED";
    throw error;
  }

  const needsContextAwarePolish =
    hasTicketContext ||
    isNoteLike;

  // Local shortcuts are fine for simple public replies, but internal notes /
  // side conversations must see ticket context or they stay uselessly vague.
  const localResult = needsContextAwarePolish ? null : tryLocalOptimize(text || "", RISK_MARKERS);

  if (localResult) {
    await recordUsage({ provider: "local", usedLlm: false });
    return {
      ...localResult,
      analysis
    };
  }

  const provider = "anthropic";
  const apiKey = await resolveApiKey();

  if (!apiKey) {
    const error = new Error("Sign in with the team password in the extension options first.");
    error.code = "PROVIDER_NOT_CONNECTED";
    throw error;
  }

  const selectedModel = selectClaudeModelForDraft(analysis);
  const worstCaseCostUsd = estimateWorstCaseCost(selectedModel.model, text || "");
  const reservation = await reserveLlmBudget(worstCaseCostUsd);
  if (!reservation.ok) {
    const degraded = degradeLocally(text || "");
    await recordUsage({ provider: "local-degraded", usedLlm: false });
    if (degraded) {
      return { ...degraded, analysis, capReached: true };
    }
    return {
      rewrittenText: text || "",
      summary: "Monthly polish budget reached — please review and send as-is, or wait until the next cycle.",
      riskFlags: analysis.riskFlags,
      provider: "local-degraded",
      usedLlm: false,
      degraded: true,
      capReached: true,
      analysis
    };
  }

  // Detect operator region (cached for the session). Fail-soft: a failure
  // returns a low-confidence result, never throws, so it cannot block polish.
  let operatorRegion = null;
  try {
    operatorRegion = await getOperatorRegion();
  } catch {
    operatorRegion = null;
  }

  // Team corrections are optional learning examples from colleagues.
  // Fail-soft: never block polish if the API is down or unconfigured.
  let teamCorrections = [];
  try {
    teamCorrections = await fetchRecentCorrections(12);
  } catch {
    teamCorrections = [];
  }

  const prompt = buildRewritePrompt({
    draftText: text || "",
    mode,
    riskFlags: analysis.riskFlags,
    operatorRegion,
    previousRewrittenText,
    addresseeGenderOverride,
    teamCorrections,
    ticketContext,
    composerKind: mode === "suggest_note" ? "internal_note" : kind
  });

  let providerResult;
  try {
    providerResult = await callAnthropic({
      apiKey,
      model: selectedModel.model,
      prompt,
      temperature: temperatureForMode(mode)
    });
  } catch (error) {
    await releaseLlmBudget(reservation.reservationId);
    throw error;
  }

  // Gender-change guard: only enforced when the agent did NOT explicitly
  // pick a gender via the toggle. If they picked one, the rewrite is *meant*
  // to use that gender even if it differs from the draft.
  if (!addresseeGenderOverride) {
    const genderChange = detectHebrewAddresseeGenderChange(text || "", providerResult.parsed.rewrittenText);

    if (genderChange.changed) {
      await releaseLlmBudget(reservation.reservationId);
      throw new Error(
        `Hebrew addressee gender changed from ${genderChange.originalGender} to ${genderChange.rewrittenGender}. Please rewrite again while preserving the customer's gender.`
      );
    }
  }

  const rewrittenText = providerResult.parsed.rewrittenText || "";
  if (isNoteLike && hasTicketContext && isVagueInternalNote(rewrittenText)) {
    await releaseLlmBudget(reservation.reservationId);
    const error = new Error(
      "Note still too vague (says a request was sent but not which). Open the hotel side conversation fully and try Suggest note again."
    );
    error.code = "NOTE_TOO_VAGUE";
    throw error;
  }

  const estimatedCostUsd = estimateCost(providerResult.model, providerResult.usage);
  await recordUsage({ provider, usedLlm: true, estimatedCostUsd, reservationId: reservation.reservationId });
  const updatedMonthlyUsage = await getMonthlyUsage();

  return {
    ...providerResult.parsed,
    provider,
    model: providerResult.model,
    modelTier: selectedModel.tier,
    modelReason: selectedModel.reason,
    analysis,
    budgetPercentUsed: updatedMonthlyUsage.percentUsed
  };
}

async function unlockTeamCredential(password) {
  const apiKey = await decryptTeamCredential({
    encryptedCredential: TEAM_CREDENTIAL,
    password
  });

  const result = await validateAnthropicCredential({
    apiKey,
    model: TEAM_CREDENTIAL.model
  });

  if (!result.ok) {
    return result;
  }

  await saveSessionCredential("anthropic", apiKey);
  return {
    ok: true,
    message: "Account signed in for this browser session. Replies will route automatically across Haiku, Sonnet, and Opus."
  };
}

async function resolveApiKey() {
  const sessionCredentials = await getSessionCredentials();
  return sessionCredentials.anthropic || "";
}

async function getProviderStatus() {
  const sessionCredentials = await getSessionCredentials();
  return {
    anthropic: {
      connected: Boolean(sessionCredentials.anthropic)
    }
  };
}

async function broadcastProviderStatus() {
  try {
    const providerStatus = await getProviderStatus();
    const tabs = await chrome.tabs.query({ url: "https://arbitrip-support.zendesk.com/*" });
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        chrome.tabs.sendMessage(tab.id, {
          type: "PROVIDER_STATUS_CHANGED",
          providerStatus
        }).catch(() => {
          // Tab may not have the content script loaded — safe to ignore.
        });
      }
    }
  } catch {
    // Best-effort broadcast; failures are non-fatal.
  }
}

async function callAnthropic({ apiKey, model, prompt, temperature }) {
  const data = await callAnthropicMessages({
    apiKey,
    body: buildAnthropicMessagesBody({
      model,
      maxTokens: 500,
      system: prompt.system,
      messages: [{ role: "user", content: prompt.user }],
      temperature
    })
  });

  const text = extractAnthropicText(data);
  return {
    model,
    usage: {
      inputTokens: data.usage?.input_tokens || 0,
      outputTokens: data.usage?.output_tokens || 0
    },
    parsed: {
      ...parseProviderJson(text),
      provider: "anthropic"
    }
  };
}

const RATES_BY_MODEL = {
  "claude-haiku-4-5": { inputPerMillion: 1, outputPerMillion: 5 },
  "claude-sonnet-4-6": { inputPerMillion: 3, outputPerMillion: 15 },
  "claude-opus-4-7": { inputPerMillion: 5, outputPerMillion: 25 }
};

const MAX_OUTPUT_TOKENS = 500;
const PROMPT_OVERHEAD_TOKENS = 800;

function getRatesForModel(model) {
  // Fail-safe to the most expensive (Opus) rate so unknown models cannot
  // accidentally undercount and slip past the per-install cap.
  return RATES_BY_MODEL[model] || RATES_BY_MODEL["claude-opus-4-7"];
}

function estimateWorstCaseCost(model, draftText) {
  const rates = getRatesForModel(model);
  const draftTokens = Math.ceil((draftText || "").length / 3);
  const inputTokens = PROMPT_OVERHEAD_TOKENS + draftTokens;
  return Number(
    (((inputTokens / 1_000_000) * rates.inputPerMillion) +
      ((MAX_OUTPUT_TOKENS / 1_000_000) * rates.outputPerMillion)).toFixed(6)
  );
}

function estimateCost(model, usage) {
  const inputTokens = usage?.inputTokens || 0;
  const outputTokens = usage?.outputTokens || 0;

  // Conservative local estimate only. Exact billing depends on the user's provider account and model.
  const rates = getRatesForModel(model);

  return Number(
    (((inputTokens / 1_000_000) * rates.inputPerMillion) +
      ((outputTokens / 1_000_000) * rates.outputPerMillion)).toFixed(6)
  );
}
