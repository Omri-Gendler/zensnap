import { getMonthlyUsage, getSettings, getUsage } from "../shared/storage.js";
import { applyTheme } from "../shared/theme.js";

const provider = document.querySelector("#provider");
const localRewrites = document.querySelector("#localRewrites");
const llmRewrites = document.querySelector("#llmRewrites");
const budget = document.querySelector("#budget");

document.querySelector("#options").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

load();

async function load() {
  const settings = await getSettings();
  const usage = await getUsage();
  const monthlyUsage = await getMonthlyUsage();

  applyTheme(document.documentElement, settings.theme);
  provider.textContent = "Claude dynamic";
  localRewrites.textContent = String(usage.localRewrites || 0);
  llmRewrites.textContent = String(usage.llmRewrites || 0);
  budget.textContent = `${monthlyUsage.percentUsed}%`;
}
