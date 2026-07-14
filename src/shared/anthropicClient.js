export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";

export function buildAnthropicMessagesBody({ model, maxTokens, system, messages, temperature }) {
  const body = {
    model,
    max_tokens: maxTokens,
    messages
  };

  if (system) {
    body.system = system;
  }

  if (typeof temperature === "number" && temperature >= 0 && temperature <= 1) {
    body.temperature = temperature;
  }

  return body;
}

export async function callAnthropicMessages({ apiKey, body }) {
  const response = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const responseBody = await response.text();
    throw new Error(`Claude request failed (${response.status}).${formatProviderBody(responseBody)}`);
  }

  return response.json();
}

export function extractAnthropicText(data) {
  return data.content?.map((part) => part.text || "").join("\n") || "";
}

export function formatProviderBody(responseBody) {
  if (!responseBody) {
    return "";
  }

  return ` Provider response: ${responseBody.slice(0, 300)}`;
}
