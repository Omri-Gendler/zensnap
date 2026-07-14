import {
  ANTHROPIC_MESSAGES_URL,
  buildAnthropicMessagesBody,
  formatProviderBody
} from "./anthropicClient.js";

export async function validateAnthropicCredential({ apiKey, model }) {
  let response;

  try {
    response = await fetch(ANTHROPIC_MESSAGES_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: JSON.stringify(buildAnthropicValidationBody(model))
    });
  } catch (error) {
    return {
      ok: false,
      message: `Sign-in could not reach the AI service. Reload the extension and check network access. ${error.message || ""}`.trim()
    };
  }

  let responseBody = "";
  if (!response.ok) {
    responseBody = await response.text();
  }

  return normalizeValidationResponse(response, "Account", responseBody);
}

export function buildAnthropicValidationBody(model) {
  return buildAnthropicMessagesBody({
    model,
    maxTokens: 8,
    messages: [{ role: "user", content: "Reply with OK." }]
  });
}

export function normalizeValidationResponse(response, providerLabel, responseBody = "") {
  if (response.ok) {
    return {
      ok: true,
      message: `${providerLabel} credential is valid.`
    };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      message: `${providerLabel} rejected the credential. Check the key and account access.`
    };
  }

  if (response.status === 429) {
    return {
      ok: false,
      message: `${providerLabel} rate limit or quota was reached.`
    };
  }

  if (response.status === 404) {
    return {
      ok: false,
      message: `${providerLabel} validation failed (404). Check that the configured model is available for this API key.${formatProviderBody(responseBody)}`
    };
  }

  return {
    ok: false,
    message: `${providerLabel} validation failed (${response.status}).${formatProviderBody(responseBody)}`
  };
}
