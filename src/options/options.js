import { getSettings, saveSettings } from "../shared/storage.js";
import { applyTheme, getSystemPrefersDark } from "../shared/theme.js";
import { resolveTeamShift } from "../shared/teamShift.js";

const fields = {
  theme: Array.from(document.querySelectorAll("input[name='theme']")),
  spellcheckLanguage: Array.from(document.querySelectorAll("input[name='spellcheckLanguage']")),
  teamPassword: document.querySelector("#teamPassword"),
  teamAccessHint: document.querySelector("#teamAccessHint"),
  accessPanel: document.querySelector("#accessPanel"),
  accessBadge: document.querySelector("#accessBadge"),
  accessBadgeLabel: document.querySelector("#accessBadge .status-label"),
  claudeConnected: document.querySelector("#claudeConnected"),
  signInForm: document.querySelector("#signInForm"),
  unlockTeam: document.querySelector("#unlockTeam"),
  unlockSpinner: document.querySelector(".login-spinner"),
  unlockLabel: document.querySelector(".login-label"),
  lockTeam: document.querySelector("#lockTeam"),
  regionStatusLabel: document.querySelector("#regionStatusLabel"),
  regionStatusDetail: document.querySelector("#regionStatusDetail")
};

const status = document.querySelector("#status");
const systemThemeQuery = matchMedia("(prefers-color-scheme: dark)");

let pending = false;

// When the options page is launched from the in-Zendesk widget (the "Polish"
// button in its disconnected state, or the preview's "Open Options" CTA),
// the URL carries `?from=widget`. After a successful sign-in we auto-close
// the tab so the agent lands back on Zendesk without an extra click.
const launchedFromWidget = (() => {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("from") === "widget";
  } catch {
    return false;
  }
})();
const AUTO_CLOSE_DELAY_MS = 1500;

fields.signInForm.addEventListener("submit", (event) => {
  event.preventDefault();
  unlockTeam();
});
fields.teamPassword.addEventListener("input", syncLoginButtonEnabled);
fields.lockTeam.addEventListener("click", lockTeam);
fields.theme.forEach((field) => field.addEventListener("change", saveTheme));
fields.spellcheckLanguage.forEach((field) => field.addEventListener("change", saveSpellcheckLanguage));
systemThemeQuery.addEventListener?.("change", () => applyTheme(document.documentElement, getSelectedTheme(), getSystemPrefersDark()));

load();

async function load() {
  const settings = await getSettings();
  setSelectedTheme(settings.theme);
  setSelectedSpellcheckLanguage(settings.spellcheckLanguage);
  applyTheme(document.documentElement, settings.theme);
  await refreshProviderStatus();
  syncLoginButtonEnabled();
  refreshRegion();
}

async function refreshRegion() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "GET_OPERATOR_REGION" });
    const region = response?.operatorRegion;
    if (!region) {
      fields.regionStatusLabel.textContent = "Region unknown";
      fields.regionStatusDetail.textContent = "Couldn't detect a region for this session.";
      return;
    }
    const shift = resolveTeamShift({ operatorRegion: region });
    fields.regionStatusLabel.textContent = formatLabel(region, shift);
    fields.regionStatusDetail.textContent = formatDetail(region, shift);
  } catch {
    fields.regionStatusLabel.textContent = "Region unknown";
    fields.regionStatusDetail.textContent = "Couldn't detect a region for this session.";
  }
}

function formatLabel(region, shift) {
  if (shift.team === "unknown") {
    if (region.region === "other") return "Other region";
    return "Region unknown";
  }
  return shift.label;
}

function formatDetail(region, shift) {
  const bits = [];
  if (region.city && region.countryName) {
    bits.push(`${region.city}, ${region.countryName}`);
  } else if (region.countryName) {
    bits.push(region.countryName);
  } else if (region.country) {
    bits.push(region.country);
  }
  if (shift.localTime && shift.timezone) {
    bits.push(`${shift.localTime} ${shift.timezone.split("/").pop()}`);
  }
  if (region.confidence === "low") {
    bits.push("based on browser locale only");
  } else if (region.confidence === "ip") {
    bits.push("from IP geolocation");
  } else if (region.confidence === "unknown") {
    bits.push("no signal available");
  }
  return bits.length ? bits.join(" · ") : "The model will fall back to the draft's language.";
}

async function saveSpellcheckLanguage() {
  const value = fields.spellcheckLanguage.find((field) => field.checked)?.value || "auto";
  await saveSettings({ spellcheckLanguage: value });
  setStatus("Spellcheck saved.");
}

function setSelectedSpellcheckLanguage(value) {
  const supported = ["auto", "en", "he"].includes(value) ? value : "auto";
  fields.spellcheckLanguage.forEach((field) => {
    field.checked = field.value === supported;
  });
}

async function saveTheme() {
  const theme = getSelectedTheme();
  await saveSettings({ theme });
  applyTheme(document.documentElement, theme);
  setStatus("Theme saved.");
}

function getSelectedTheme() {
  return fields.theme.find((field) => field.checked)?.value || "system";
}

function setSelectedTheme(theme) {
  const supportedTheme = ["system", "light", "dark"].includes(theme) ? theme : "system";
  fields.theme.forEach((field) => {
    field.checked = field.value === supportedTheme;
  });
}

async function unlockTeam() {
  if (pending) return;
  const password = fields.teamPassword.value.trim();
  if (!password) {
    fields.teamPassword.focus();
    return;
  }

  setPending(true);
  setStatus("Signing in…");

  try {
    const response = await chrome.runtime.sendMessage({
      type: "UNLOCK_TEAM_CREDENTIAL",
      password
    });

    if (response?.ok) {
      fields.teamPassword.value = "";
      if (launchedFromWidget) {
        setStatus("Signed in. Returning to your reply…");
        scheduleAutoClose();
      } else {
        setStatus("Signed in.");
      }
    } else {
      setStatus(response?.message || "Sign-in failed. Check the password and try again.");
      fields.teamPassword.select();
    }
  } catch (error) {
    setStatus(error?.message || "Sign-in failed. Try again.");
  } finally {
    setPending(false);
    await refreshProviderStatus();
    syncLoginButtonEnabled();
  }
}

async function lockTeam() {
  if (pending) return;
  setPending(true);
  setStatus("Signing out…");
  try {
    await chrome.runtime.sendMessage({ type: "LOCK_TEAM_CREDENTIAL" });
    fields.teamPassword.value = "";
    setStatus("Signed out.");
  } catch (error) {
    setStatus(error?.message || "Sign-out failed.");
  } finally {
    setPending(false);
    await refreshProviderStatus();
    syncLoginButtonEnabled();
  }
}

async function refreshProviderStatus() {
  const response = await chrome.runtime.sendMessage({ type: "GET_PROVIDER_STATUS" });
  const isConnected = Boolean(response?.providerStatus?.anthropic?.connected);
  applyAccessState(isConnected);
}

function applyAccessState(isConnected) {
  const state = isConnected ? "signed-in" : "signed-out";
  fields.accessPanel.dataset.state = state;
  fields.accessBadge.dataset.state = state;
  fields.accessBadgeLabel.textContent = isConnected ? "Signed in" : "Signed out";

  fields.claudeConnected.hidden = !isConnected;
  fields.signInForm.hidden = isConnected;

  fields.teamAccessHint.textContent = isConnected
    ? "You're signed in for this browser session. Logout to disconnect."
    : "Sign in with the Arbitrip team password to enable polish for this browser session.";
}

function syncLoginButtonEnabled() {
  const hasPassword = fields.teamPassword.value.trim().length > 0;
  fields.unlockTeam.disabled = pending || !hasPassword;
}

function setPending(value) {
  pending = value;
  fields.unlockTeam.disabled = pending || fields.teamPassword.value.trim().length === 0;
  fields.lockTeam.disabled = pending;
  fields.unlockSpinner.hidden = !pending;
  fields.unlockLabel.textContent = pending ? "Signing in…" : "Login";
  fields.teamPassword.disabled = pending;
}

function setStatus(message) {
  status.textContent = message || "";
}

let autoCloseTimer = null;
function scheduleAutoClose() {
  if (autoCloseTimer) {
    return;
  }
  autoCloseTimer = setTimeout(closeOptionsTab, AUTO_CLOSE_DELAY_MS);
}

async function closeOptionsTab() {
  try {
    // chrome.tabs.getCurrent + chrome.tabs.remove is the only path that
    // actually closes the tab from an options page. window.close() is
    // blocked by Chrome when the page wasn't opened via window.open.
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id !== undefined) {
      await chrome.tabs.remove(tab.id);
      return;
    }
  } catch {
    // Fall through to the no-op fallback below.
  }
  // If chrome.tabs isn't available (e.g. options opened in a popup window),
  // try window.close() as a best effort. It silently fails on regular tabs.
  try { window.close(); } catch { /* ignore */ }
}
