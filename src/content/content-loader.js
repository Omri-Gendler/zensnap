// Classic content-script entry (no import/export).
// Chrome still often fails static `import` in content_scripts even with
// type:"module", so we load the real module via chrome.runtime.getURL.
(async () => {
  try {
    await import(chrome.runtime.getURL("src/content/content.js"));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("[Arbitrip] Failed to load content module:", error);
  }
})();
