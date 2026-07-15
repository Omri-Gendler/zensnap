# Arbitrip Writing Helper — Chrome extension

A Manifest V3 Chrome extension that polishes Zendesk replies in English and Hebrew.

The extension only runs on:

```
https://arbitrip-support.zendesk.com/*
```

## Layout

```
apps/extension/
├── manifest.json              MV3 manifest, host & command permissions
├── assets/icons/              Toolbar + brand icons
└── src/
    ├── background/            Service worker (provider calls, cap, cost)
    ├── content/               Zendesk-injected toolbar + preview
    ├── options/               Options page (sign in, theme, spellcheck, quota)
    ├── popup/                 Toolbar popup (usage stats)
    └── shared/                Pure modules: prompt, model routing, storage,
                               local optimizer, risk markers, theme helpers,
                               provider validation, encrypted credential.
```

All shared modules are unit-tested under `tests/`.

## Load locally

1. Open Chrome → `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select the `apps/extension` folder.
5. Pin the extension from Chrome's puzzle-piece menu.

## Sign in (per browser session)

1. Click the Arbitrip icon → **Open options**.
2. Enter the team password issued by your team lead.
3. Closing Chrome signs you out — sign in again next session.

The decrypted provider key lives in `chrome.storage.session` and never leaves
the browser.

## Behavior at a glance

- The polish pillar attaches to Zendesk **public replies**, **internal notes**,
  and **side conversations**.
- Before polishing, the extension scrapes visible ticket / side-conversation
  text and passes it as context so rewrites stay specific (e.g. gluten-free
  breakfast, not a vague "request was sent").
- On internal notes, **Suggest note** drafts a Hebrew ops note from the open
  main thread + side conversation. Vague "נשלחה בקשה למלון" without naming
  *which* request is rejected.
- Short, low-risk drafts (≤ 18 words, no risk markers, no numbers/emails) are
  rewritten locally with no LLM call. Internal notes, side conversations, and
  drafts with scraped ticket context always use the LLM when connected.
- Longer drafts route automatically across **Haiku → Sonnet → Opus** based on
  word count and risk-flag count. The agent never picks a model.
- The preview is draggable, supports Apply / Rephrase / Cancel, auto-detects
  Hebrew vs English (RTL on the textarea only), and switches the spell-check
  dictionary live as the user types.
- A pre-send gate intercepts the Zendesk Send button on unpolished **public**
  drafts and offers Polish now / Send as-is.

## Quota & cap

- Per-browser-profile soft cap defined in `src/shared/config.js`
  (`MONTHLY_LLM_CAP_USD`).
- Worst-case cost is **reserved before the call** and committed/released
  after, so concurrent polishes can't slip past the cap.
- When the cap is reached, drafts get a basic local cleanup instead of
  failing — the agent is never blocked from sending.

The hard, server-side ceiling is configured at the Anthropic workspace level on
the team API key. The local cap is an in-product guardrail, not a security
control.

## Encrypted team key

The shipped extension build ships an encrypted credential in
`src/shared/config.js`. To regenerate it:

```bash
ANTHROPIC_API_KEY=... TEAM_PASSWORD=... npm run encrypt:team-key
```

Paste the JSON output into the `TEAM_CREDENTIAL` constant. Do not commit a real
production credential.

## Shared corrections (Render)

When an agent edits the AI preview before Apply, that correction is saved to a
shared backend so teammates' future polishes can learn from it.

See [`backend/README.md`](backend/README.md) for local setup and Render deploy.
After deploy, put the service URL and `TEAM_API_KEY` into:

```js
// src/shared/config.js
CORRECTIONS_API_BASE_URL
CORRECTIONS_API_KEY
```

## Verify

From the repository root:

```bash
npm test                    # unit tests for all shared modules
npm run check:extension     # manifest / file-layout sanity
```
