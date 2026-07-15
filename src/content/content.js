import { classifyComposerContext } from "../shared/zendeskSafety.js";
import { extractTicketContextFromDocument } from "../shared/ticketContext.js";

let activeEditor = null;
let lastOriginalText = "";
let pendingRewrite = null;
let draggedToolbarPosition = null;
let toolbarDrag = null;
let draggedPreviewPosition = null;
let previewDrag = null;
let lastToolbarRect = null;
let providerConnected = false;
let spellcheckLanguagePreference = "auto";
let busy = false;
let applyInFlight = false;

const editorPolishState = new WeakMap();
let allowSendUntil = 0;
const POLISH_GATE_MIN_WORDS = 4;
const SEND_LABEL_PATTERN = /\b(submit|send|reply|publish|update ticket|submit as|post)\b/iu;
const SEND_LABEL_PATTERN_HE = /(שלח|שליחה|פרסם|פרסום|עדכן)/u;

const HEBREW_LETTER_PATTERN = /[\u0590-\u05ff]/u;

const toolbar = createToolbar();
const preview = createPreview();
document.documentElement.append(toolbar, preview.container);
loadTheme();
refreshProviderState();

document.addEventListener("focusin", handleFocusIn, true);
document.addEventListener("pointerdown", handleDocumentPointerDown, true);
document.addEventListener("click", handleDocumentClickForSendGate, true);
document.addEventListener("keydown", handleDocumentKeydownForSendGate, true);
window.addEventListener("resize", positionFloatingUi);
window.addEventListener("scroll", positionFloatingUi, true);
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", loadTheme);

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "COMMAND_OPTIMIZE_ACTIVE") {
    optimizeActive("optimize");
  }
  if (message?.type === "PROVIDER_STATUS_CHANGED") {
    providerConnected = Boolean(message.providerStatus?.anthropic?.connected);
    applyProviderStateToToolbar();
  }
});

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName === "local" && changes.arbitrip_helper_settings) {
    loadTheme();
  }

  if (
    (areaName === "session" || areaName === "local") &&
    changes.arbitrip_helper_session_credentials
  ) {
    refreshProviderState();
  }
});

setInterval(() => {
  if (activeEditor && !isActiveComposerAvailable()) {
    hideToolbar();
  }
}, 1500);

function handleFocusIn(event) {
  if (isHelperElement(event.target)) {
    return;
  }

  const editor = findEditor(event.target);
  if (!editor || !isSupportedComposer(editor)) {
    hideToolbar();
    return;
  }

  activeEditor = editor;
  toolbar.hidden = false;
  applyTextDirection(activeEditor, getEditorText(activeEditor));
  applyProviderStateToToolbar();
  updateToolbarForComposer();
  positionToolbar();
}

function handleDocumentPointerDown(event) {
  if (toolbar.hidden || isHelperElement(event.target)) {
    return;
  }

  const editor = findEditor(event.target);
  if (editor && editor === activeEditor && isSupportedComposer(editor)) {
    return;
  }

  if (!editor || !isSupportedComposer(editor)) {
    hideToolbar();
  }
}

function findEditor(target) {
  if (!(target instanceof Element)) {
    return null;
  }

  if (isEditable(target)) {
    return target;
  }

  return target.closest("textarea, [contenteditable='true'], [role='textbox']");
}

function isEditable(element) {
  if (element instanceof HTMLTextAreaElement) {
    return true;
  }

  if (element.getAttribute("contenteditable") === "true") {
    return true;
  }

  return element.getAttribute("role") === "textbox" && element.isContentEditable;
}

function isSupportedComposer(editor) {
  if (!location.href.startsWith("https://arbitrip-support.zendesk.com/")) {
    return false;
  }

  return getComposerClassification(editor).isSupported;
}

function getComposerClassification(editor) {
  const context = getNearbyText(editor).toLowerCase();
  return classifyComposerContext(context, location.pathname);
}

function isHelperElement(target) {
  return target instanceof Node && (toolbar.contains(target) || preview.container.contains(target));
}

function isActiveComposerAvailable() {
  return Boolean(
    activeEditor &&
    document.contains(activeEditor) &&
    isSupportedComposer(activeEditor)
  );
}

function hideToolbar() {
  activeEditor = null;
  pendingRewrite = null;
  toolbar.hidden = true;
  preview.container.hidden = true;
}

function getNearbyText(editor) {
  let node = editor;
  let text = "";

  for (let depth = 0; depth < 5 && node; depth += 1) {
    text += ` ${node.getAttribute?.("aria-label") || ""}`;
    text += ` ${node.getAttribute?.("data-test-id") || ""}`;
    text += ` ${node.textContent?.slice(0, 500) || ""}`;
    node = node.parentElement;
  }

  return text;
}

function getEditorText(editor) {
  if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
    return editor.value;
  }

  return editor.innerText || editor.textContent || "";
}

function setEditorText(editor, text) {
  applyTextDirection(editor, text);

  const debug = (label, extra) => {
    // eslint-disable-next-line no-console
    console.info(`[Arbitrip] setEditorText ${label}`, {
      tag: editor.tagName,
      role: editor.getAttribute("role"),
      contentEditable: editor.getAttribute("contenteditable"),
      classes: editor.className,
      ...extra
    });
  };

  // Plain text inputs: setting `.value` and firing the React-friendly events
  // is enough. Use the native value setter so React's controlled-input
  // tracking sees the change.
  if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
    debug("textarea/input path");
    setNativeInputValue(editor, text);
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }));
    editor.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  editor.focus();

  // CKEditor 5 (used by Zendesk's modern composer) ignores execCommand and
  // synthetic input events. It exposes its instance via the `ckeditorInstance`
  // property on the editable element. Try that first.
  if (replaceCKEditor5(editor, text)) {
    debug("contenteditable: CKEditor 5 path took");
    return;
  }

  // Modern frameworks (Lexical, Slate, ProseMirror, Draft.js) listen for
  // beforeinput with the right inputType.
  if (replaceContentEditableViaBeforeInput(editor, text)) {
    debug("contenteditable: beforeinput path took");
    return;
  }

  if (replaceContentEditableViaExecCommand(editor, text)) {
    debug("contenteditable: execCommand path took");
    return;
  }

  debug("contenteditable: falling back to paste");
  replaceContentEditableViaPaste(editor, text);
}

function replaceCKEditor5(editor, text) {
  // Workaround that mirrors what a human would do: focus the editable,
  // press Ctrl/Cmd+A to select everything, then paste the new text.
  // Omnicomposer + CKEditor 5 have a proper keyboard + clipboard pipeline
  // that handles select-all and paste correctly, regardless of which
  // wrapper layers sit on top.
  try {
    editor.focus();

    // Step 1: simulate Ctrl/Cmd+A to select all content. CKEditor 5
    // listens for this keystroke at the keystroke handler level, which
    // updates its model selection (the actual blocker we hit before).
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
    const selectAllInit = {
      bubbles: true,
      cancelable: true,
      key: "a",
      code: "KeyA",
      keyCode: 65,
      which: 65,
      ctrlKey: !isMac,
      metaKey: isMac
    };
    editor.dispatchEvent(new KeyboardEvent("keydown", selectAllInit));
    editor.dispatchEvent(new KeyboardEvent("keypress", selectAllInit));
    editor.dispatchEvent(new KeyboardEvent("keyup", selectAllInit));

    // Belt-and-braces: also call the editor instance's selectAll command
    // directly if we can find it. Doesn't hurt if the keystroke already
    // worked.
    const instance = findCKEditorInstance(editor);
    if (instance && typeof instance.execute === "function") {
      try { instance.execute("selectAll"); } catch { /* ignore */ }
    }

    // Step 2: dispatch a paste event with the new content. CKEditor's
    // clipboard pipeline replaces the current selection (now everything)
    // with the pasted content.
    let dataTransfer = null;
    try {
      dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", text);
      dataTransfer.setData("text/html", textToCKEditorHtml(text));
    } catch {
      dataTransfer = null;
    }

    if (dataTransfer) {
      const pasteEvent = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer
      });
      editor.dispatchEvent(pasteEvent);
    }

    // eslint-disable-next-line no-console
    console.info("[Arbitrip] CKEditor selectAll-then-paste applied");
    return true;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("[Arbitrip] CKEditor selectAll-then-paste threw", error);
    return false;
  }
}

// Compare the editor's current data against what we just set so we can see
// in the console whether the replace actually took effect.
function verifyOrLog(instance, expectedHtml, strategy) {
  try {
    const after = typeof instance.getData === "function" ? instance.getData() : null;
    const matches = typeof after === "string" && after.replace(/\s+/g, "") === expectedHtml.replace(/\s+/g, "");
    // eslint-disable-next-line no-console
    console.info(`[Arbitrip] CKEditor ${strategy}: applied`, {
      matches,
      expectedLength: expectedHtml.length,
      afterLength: after?.length ?? null,
      afterStart: after?.slice(0, 120) ?? null
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(`[Arbitrip] CKEditor ${strategy} verify failed`, error);
  }
}

function findCKEditorInstance(start) {
  // Walk up from the editable. CKEditor 5 attaches `ckeditorInstance` to
  // the editable view's DOM root (the `.ck-editor__editable` div), which is
  // typically the element we already have.
  let node = start;
  while (node) {
    if (node.ckeditorInstance) {
      return node.ckeditorInstance;
    }
    node = node.parentElement;
  }

  // Some integrations expose the instance only on .ck-editor or on a
  // toplevel wrapper. Scan the whole document for any .ck-rooted element
  // that carries a ckeditorInstance.
  const candidates = document.querySelectorAll(".ck, .ck-editor, .ck-editor__editable");
  for (const candidate of candidates) {
    if (candidate.ckeditorInstance) {
      return candidate.ckeditorInstance;
    }
  }
  return null;
}

function textToCKEditorHtml(text) {
  const trimmed = String(text || "");
  if (!trimmed) {
    return "<p></p>";
  }
  // CKEditor's default schema uses paragraphs as block boundaries. Convert
  // double newlines into paragraph breaks and single newlines into <br>.
  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`);
  return paragraphs.join("");
}

// Setting `.value` on a controlled React input dispatches an input event but
// React's own tracking ignores it because the value didn't change "through
// React." Use the native HTMLInputElement / HTMLTextAreaElement value setter
// to bypass that and ensure React sees the new value.
function setNativeInputValue(element, value) {
  const proto = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(element, value);
  } else {
    element.value = value;
  }
}

function replaceContentEditableViaBeforeInput(editor, text) {
  // Modern editor frameworks listen for beforeinput with the right inputType.
  // "insertReplacementText" is the spec-blessed way to say "replace the
  // current selection with this text." Some editors interpret it as "replace
  // the current selection," which only works if there's actually a selection.
  // Use select-all via execCommand first (most editors honor it) so the
  // insert replaces rather than appends.
  try {
    document.execCommand("selectAll", false);
  } catch {
    selectEditorContents(editor);
  }

  let dataTransfer = null;
  try {
    dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", text);
  } catch {
    dataTransfer = null;
  }

  const before = new InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    inputType: "insertReplacementText",
    data: text,
    dataTransfer
  });

  const accepted = editor.dispatchEvent(before);
  if (!accepted) {
    // Editor cancelled the event and will handle the insert itself. We assume
    // the editor's own beforeinput handler did the right thing.
    return true;
  }

  // Editor didn't cancel — it doesn't know about beforeinput. Fall through
  // to the next strategy.
  return false;
}

function replaceContentEditableViaExecCommand(editor, text) {
  selectEditorContents(editor);
  // execCommand is deprecated but still works in most contenteditables today.
  // Chrome may print a deprecation warning; that's fine.
  let ok = false;
  try {
    ok = document.execCommand("insertText", false, text);
  } catch {
    ok = false;
  }
  if (ok) {
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }));
    return true;
  }
  return false;
}

function replaceContentEditableViaPaste(editor, text) {
  editor.focus();

  // Hard-clear the editor first by mutating the DOM directly. CKEditor 5
  // ignores DOM Range selections, execCommand selectAll, AND synthetic Ctrl+A
  // keyboard events when the editable is embedded in its model. The most
  // reliable trick is: empty the inner content, then dispatch a paste event
  // so the editor re-syncs and inserts the new content into the now-empty
  // model.
  while (editor.firstChild) {
    editor.removeChild(editor.firstChild);
  }
  editor.appendChild(document.createElement("br"));

  // Place a DOM selection inside the empty editor so the paste event has a
  // valid insertion point.
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);

  let dataTransfer = null;
  try {
    dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", text);
    dataTransfer.setData("text/html", textToCKEditorHtml(text));
  } catch {
    dataTransfer = null;
  }

  if (dataTransfer) {
    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer
    });
    editor.dispatchEvent(pasteEvent);
  }

  // Belt and braces: also fire a generic input event so any listener that
  // refreshes from the DOM has a chance to pick up the change.
  editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }));
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function selectEditorContents(editor) {
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(editor);
  selection.removeAllRanges();
  selection.addRange(range);
}

function createToolbar() {
  const element = document.createElement("div");
  const logoUrl = chrome.runtime.getURL("assets/icons/icon-48.png");
  element.className = "arbitrip-helper-toolbar";
  element.hidden = true;
  element.innerHTML = `
    <button type="button" class="arbitrip-helper-drag" data-action="drag" aria-label="Move Arbitrip helper">
      <span aria-hidden="true"></span>
    </button>
    <span class="arbitrip-helper-identity" data-tooltip="Arbitrip AI"><span class="arbitrip-helper-brand" aria-label="Arbitrip AI" tabindex="0"><img src="${logoUrl}" alt=""></span></span>
    <span class="arbitrip-helper-status" data-state="idle"><span class="arbitrip-helper-progress" aria-hidden="true"></span><span class="arbitrip-helper-status-text">Ready</span></span>
    <span class="arbitrip-helper-tooltip" data-tooltip="Polish reply"><button type="button" class="arbitrip-helper-primary" data-mode="optimize"><span aria-hidden="true">✦</span><span>Polish</span></button></span>
    <span class="arbitrip-helper-tooltip" data-tooltip="Draft note from ticket + side conversation"><button type="button" data-mode="suggest_note" data-note-only hidden><span aria-hidden="true">✎</span><span>Suggest note</span></button></span>
    <button type="button" data-action="undo">Undo</button>
  `;

  element.addEventListener("pointerdown", handleToolbarPointerDown);
  element.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (!button || !element.contains(button)) {
      return;
    }

    if (button.dataset.action === "drag") {
      return;
    }

    const mode = button.dataset.mode;
    if (mode) {
      if (mode === "optimize" && !providerConnected) {
        chrome.runtime.sendMessage({ type: "OPEN_OPTIONS", from: "widget" });
        return;
      }
      optimizeActive(mode);
      return;
    }

    if (button.dataset.action === "undo") {
      undoActive();
    }
  });

  return element;
}

function handleToolbarPointerDown(event) {
  const target = event.target;
  const dragButton = target instanceof Element ? target.closest("[data-action='drag']") : null;

  if (!dragButton) {
    return;
  }

  event.preventDefault();
  const rect = toolbar.getBoundingClientRect();
  toolbarDrag = {
    pointerId: event.pointerId,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top
  };
  toolbar.classList.add("is-dragging");
  toolbar.setPointerCapture?.(event.pointerId);
  toolbar.addEventListener("pointermove", handleToolbarPointerMove);
  toolbar.addEventListener("pointerup", finishToolbarDrag);
  toolbar.addEventListener("pointercancel", finishToolbarDrag);
}

function handleToolbarPointerMove(event) {
  if (!toolbarDrag || event.pointerId !== toolbarDrag.pointerId) {
    return;
  }

  const toolbarWidth = toolbar.offsetWidth || 360;
  const toolbarHeight = toolbar.offsetHeight || 42;
  const left = clamp(event.clientX - toolbarDrag.offsetX, 8, window.innerWidth - toolbarWidth - 8);
  const top = clamp(event.clientY - toolbarDrag.offsetY, 8, window.innerHeight - toolbarHeight - 8);

  draggedToolbarPosition = { left, top };
  toolbar.style.left = `${left}px`;
  toolbar.style.top = `${top}px`;
  toolbar.dataset.placement = "dragged";
}

function finishToolbarDrag(event) {
  if (toolbarDrag && event.pointerId === toolbarDrag.pointerId) {
    toolbar.releasePointerCapture?.(event.pointerId);
  }

  toolbarDrag = null;
  toolbar.classList.remove("is-dragging");
  toolbar.removeEventListener("pointermove", handleToolbarPointerMove);
  toolbar.removeEventListener("pointerup", finishToolbarDrag);
  toolbar.removeEventListener("pointercancel", finishToolbarDrag);
}

function createPreview() {
  const container = document.createElement("div");
  const logoUrl = chrome.runtime.getURL("assets/icons/icon-48.png");
  container.className = "arbitrip-helper-preview";
  container.hidden = true;
  container.dir = "ltr";
  container.lang = "en";
  container.innerHTML = `
    <div class="arbitrip-helper-preview-header" data-action="drag" title="Drag to reposition">
      <span class="arbitrip-helper-preview-grip" aria-hidden="true"></span>
      <span class="arbitrip-helper-preview-title"><span class="arbitrip-helper-brand" aria-hidden="true"><img src="${logoUrl}" alt=""></span>Review optimized reply</span>
      <button type="button" data-action="close" aria-label="Close preview">×</button>
    </div>
    <div class="arbitrip-helper-preview-body">
      <div class="arbitrip-helper-textarea-wrap">
        <textarea aria-label="Optimized reply preview"></textarea>
        <div class="arbitrip-helper-loader" aria-hidden="true">
          <span class="arbitrip-helper-loader-line"></span>
          <span class="arbitrip-helper-loader-line"></span>
          <span class="arbitrip-helper-loader-line"></span>
          <span class="arbitrip-helper-loader-line"></span>
        </div>
      </div>
      <fieldset class="arbitrip-helper-gender-toggle" hidden>
        <legend>Gender</legend>
        <label data-value="masculine">
          <input type="radio" name="arbitrip-gender" value="masculine">
          <span>♂</span>
        </label>
        <label data-value="neutral">
          <input type="radio" name="arbitrip-gender" value="neutral">
          <span>·</span>
        </label>
        <label data-value="feminine">
          <input type="radio" name="arbitrip-gender" value="feminine">
          <span>♀</span>
        </label>
      </fieldset>
      <div class="arbitrip-helper-preview-meta"></div>
    </div>
    <div class="arbitrip-helper-error" hidden></div>
    <div class="arbitrip-helper-preview-actions">
      <span class="arbitrip-helper-credit">Made with ♥ by Orel J.</span>
      <button type="button" data-action="options">Options</button>
      <button type="button" data-action="send-anyway" hidden>Send as-is</button>
      <button type="button" data-action="cancel">Cancel</button>
      <button type="button" data-action="rephrase" class="arbitrip-helper-rephrase" hidden><span aria-hidden="true">↻</span><span>Rephrase</span></button>
      <button type="button" class="arbitrip-helper-primary" data-action="polish-now" hidden><span aria-hidden="true">✦</span><span>Polish now</span></button>
      <button type="button" class="arbitrip-helper-primary arbitrip-helper-commit" data-action="apply"><span aria-hidden="true">✓</span><span>Apply to reply</span></button>
    </div>
  `;

  const textarea = container.querySelector("textarea");
  const meta = container.querySelector(".arbitrip-helper-preview-meta");
  const error = container.querySelector(".arbitrip-helper-error");
  const genderToggle = container.querySelector(".arbitrip-helper-gender-toggle");

  textarea.addEventListener("input", () => {
    applyTextDirection(textarea, textarea.value);
  });

  container.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (!button || !container.contains(button)) {
      return;
    }

    if (button.dataset.action === "apply") {
      applyPendingRewrite(textarea.value);
    } else if (button.dataset.action === "polish-now") {
      preview.container.classList.remove("is-pre-send-gate");
      closePreview();
      optimizeActive("optimize");
    } else if (button.dataset.action === "rephrase") {
      rephrasePreview();
    } else if (button.dataset.action === "send-anyway") {
      sendAnyway();
    } else if (button.dataset.action === "options") {
      // The preview's Options button typically appears in the not-connected
      // state, so propagate the from=widget signal so the options page can
      // auto-close after sign-in.
      const fromFlag = preview.container.classList.contains("is-not-connected") ? "widget" : null;
      chrome.runtime.sendMessage(
        fromFlag
          ? { type: "OPEN_OPTIONS", from: fromFlag }
          : { type: "OPEN_OPTIONS" }
      );
    } else {
      closePreview();
    }
  });

  const header = container.querySelector(".arbitrip-helper-preview-header");
  header.addEventListener("pointerdown", handlePreviewPointerDown);

  return { container, textarea, meta, error, header, genderToggle };
}

function handlePreviewPointerDown(event) {
  if (event.target instanceof Element && event.target.closest("button")) {
    return;
  }

  event.preventDefault();
  const rect = preview.container.getBoundingClientRect();
  previewDrag = {
    pointerId: event.pointerId,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top
  };
  preview.container.classList.add("is-dragging");
  preview.header.setPointerCapture?.(event.pointerId);
  preview.header.addEventListener("pointermove", handlePreviewPointerMove);
  preview.header.addEventListener("pointerup", finishPreviewDrag);
  preview.header.addEventListener("pointercancel", finishPreviewDrag);
}

function handlePreviewPointerMove(event) {
  if (!previewDrag || event.pointerId !== previewDrag.pointerId) {
    return;
  }

  const width = preview.container.offsetWidth || 540;
  const height = preview.container.offsetHeight || 320;
  const left = clamp(event.clientX - previewDrag.offsetX, 8, window.innerWidth - width - 8);
  const top = clamp(event.clientY - previewDrag.offsetY, 8, window.innerHeight - height - 8);

  draggedPreviewPosition = { left, top };
  preview.container.style.left = `${left}px`;
  preview.container.style.top = `${top}px`;
  preview.container.style.right = "auto";
  preview.container.style.bottom = "auto";
}

function finishPreviewDrag(event) {
  if (previewDrag && event.pointerId === previewDrag.pointerId) {
    preview.header.releasePointerCapture?.(event.pointerId);
  }

  previewDrag = null;
  preview.container.classList.remove("is-dragging");
  preview.header.removeEventListener("pointermove", handlePreviewPointerMove);
  preview.header.removeEventListener("pointerup", finishPreviewDrag);
  preview.header.removeEventListener("pointercancel", finishPreviewDrag);
}

function closePreview() {
  preview.container.hidden = true;
  preview.container.classList.remove("is-loading");
  if (preview.genderToggle) {
    // Reset toggle state when the preview closes so the next polish session
    // re-infers from a fresh draft.
    preview.genderToggle.hidden = true;
    preview.genderToggle.removeAttribute("data-auto");
    setSelectedAddresseeGender(null);
  }
  draggedPreviewPosition = null;
  lastToolbarRect = null;
  preview.container.style.left = "";
  preview.container.style.top = "";
  if (activeEditor && isActiveComposerAvailable()) {
    toolbar.hidden = false;
    positionToolbar();
  }
}

function positionToolbar() {
  if (!activeEditor || toolbar.hidden) {
    return;
  }

  if (!isActiveComposerAvailable()) {
    hideToolbar();
    return;
  }

  const toolbarWidth = Math.min(toolbar.offsetWidth || 360, window.innerWidth - 16);
  const toolbarHeight = toolbar.offsetHeight || 42;

  if (draggedToolbarPosition) {
    const left = clamp(draggedToolbarPosition.left, 8, window.innerWidth - toolbarWidth - 8);
    const top = clamp(draggedToolbarPosition.top, 8, window.innerHeight - toolbarHeight - 8);
    draggedToolbarPosition = { left, top };
    toolbar.style.top = `${top}px`;
    toolbar.style.left = `${left}px`;
    toolbar.dataset.placement = "dragged";
    return;
  }

  const rect = activeEditor.getBoundingClientRect();
  const margin = 8;
  const gap = 10;
  const fitsAboveEditor = rect.top - toolbarHeight - gap >= 8;
  const fitsBelowEditor = rect.bottom + toolbarHeight + gap <= window.innerHeight - 8;
  const fitsInsideEditorTop = rect.height >= toolbarHeight + 96
    && rect.width >= Math.min(toolbarWidth, 360) + margin * 2;

  let top;
  let left;
  let placement;

  if (fitsAboveEditor) {
    top = rect.top - toolbarHeight - gap;
    left = rect.right - toolbarWidth;
    placement = "above";
  } else if (fitsInsideEditorTop) {
    top = rect.top + margin;
    left = rect.right - toolbarWidth - margin;
    placement = "dock-top";
  } else if (fitsBelowEditor) {
    top = rect.bottom + gap;
    left = rect.right - toolbarWidth;
    placement = "below";
  } else {
    top = Math.max(8, rect.top + margin);
    left = rect.right - toolbarWidth - margin;
    placement = "dock-top";
  }

  top = clamp(top, 8, window.innerHeight - toolbarHeight - 8);
  left = clamp(left, 8, window.innerWidth - toolbarWidth - 8);

  toolbar.style.top = `${top}px`;
  toolbar.style.left = `${left}px`;
  toolbar.dataset.placement = placement;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function setBusy(value) {
  busy = Boolean(value);
  toolbar.classList.toggle("is-busy", busy);
  preview.container.classList.toggle("is-busy", busy);
}

// Inferred Hebrew addressee gender for the toggle UI. Mirrors the more
// thorough detector in shared/hebrewGender.js but stays inline here because
// the content script is loaded without ES module imports. Keep the cue
// lists in sync with shared/hebrewGender.js when they change.
const HEBREW_FEMININE_CUES = /\b(?:פני|תראי|ראי|שלחי|בדקי|עדכני|אשרי|צרפי|מלאי|בחרי|היכנסי|נסי|תוכלי|תרצי|תהיי|תקבלי)\b/u;
const HEBREW_MASCULINE_CUES = /\b(?:פנה|תראה|ראה|שלח|בדוק|עדכן|אשר|צרף|מלא|בחר|היכנס|נסה|תוכל|תרצה|תהיה|תקבל)\b/u;

function inferAddresseeToggleForDraft(draftText) {
  const text = String(draftText || "");
  const isHebrew = HEBREW_LETTER_PATTERN.test(text);
  if (!isHebrew) {
    return { visible: false, defaultValue: "neutral" };
  }
  const hasFeminine = HEBREW_FEMININE_CUES.test(text);
  const hasMasculine = HEBREW_MASCULINE_CUES.test(text);
  if (hasFeminine && !hasMasculine) {
    return { visible: true, defaultValue: "feminine" };
  }
  if (hasMasculine && !hasFeminine) {
    return { visible: true, defaultValue: "masculine" };
  }
  return { visible: true, defaultValue: "neutral" };
}

function getSelectedAddresseeGender() {
  if (!preview.genderToggle || preview.genderToggle.hidden) {
    return null;
  }
  const checked = preview.genderToggle.querySelector("input[name='arbitrip-gender']:checked");
  return checked ? checked.value : null;
}

function setSelectedAddresseeGender(value) {
  if (!preview.genderToggle) {
    return;
  }
  const radios = preview.genderToggle.querySelectorAll("input[name='arbitrip-gender']");
  let matched = false;
  radios.forEach((radio) => {
    const checked = radio.value === value;
    radio.checked = checked;
    if (checked) matched = true;
  });
  if (!matched) {
    const fallback = preview.genderToggle.querySelector("input[value='neutral']");
    if (fallback) fallback.checked = true;
  }
}

function configureGenderToggleFromDraft(draftText) {
  if (!preview.genderToggle) {
    return;
  }
  const inference = inferAddresseeToggleForDraft(draftText);
  preview.genderToggle.hidden = !inference.visible;
  if (inference.visible) {
    setSelectedAddresseeGender(inference.defaultValue);
    // Record which segment is the auto-detected default so the CSS can
    // highlight it with a subtle "Auto" hint, even if the agent later
    // clicks a different segment.
    preview.genderToggle.dataset.auto = inference.defaultValue;
  } else {
    preview.genderToggle.removeAttribute("data-auto");
  }
}

function setPreviewButtonVisibility({ polish, sendAnyway, apply, rephrase = false }) {
  const polishBtn = preview.container.querySelector("[data-action='polish-now']");
  const sendBtn = preview.container.querySelector("[data-action='send-anyway']");
  const applyBtn = preview.container.querySelector("[data-action='apply']");
  const rephraseBtn = preview.container.querySelector("[data-action='rephrase']");
  if (polishBtn) polishBtn.hidden = !polish;
  if (sendBtn) sendBtn.hidden = !sendAnyway;
  if (applyBtn) applyBtn.hidden = !apply;
  if (rephraseBtn) rephraseBtn.hidden = !rephrase;
}

function positionFloatingUi() {
  positionToolbar();
  positionPreview();
}

async function optimizeActive(mode) {
  if (busy) {
    return;
  }
  if (!activeEditor) {
    return;
  }

  const text = getEditorText(activeEditor);
  applyTextDirection(activeEditor, text);
  const isSuggestNote = mode === "suggest_note";

  if (!text.trim() && !isSuggestNote) {
    setStatus("Empty", "idle");
    return;
  }

  setBusy(true);
  setStatus("Checking", "loading");

  try {
    try {
      const status = await chrome.runtime.sendMessage({ type: "GET_PROVIDER_STATUS" });
      const isLikelyLocal = !isSuggestNote && text.trim().split(/\s+/u).length <= 12;
      if (!status?.providerStatus?.anthropic?.connected && !isLikelyLocal) {
        setStatus("Setup", "error");
        lastOriginalText = text;
        showNotConnected();
        return;
      }
    } catch {
      // Network/messaging error. Fall through and let the optimize call surface the real problem.
    }

    setStatus(isSuggestNote ? "Drafting note" : "Polishing", "loading");

    // Pre-configure the gender toggle from the draft so its value is
    // available to send with the polish call. The toggle stays hidden for
    // non-Hebrew drafts / notes.
    configureGenderToggleFromDraft(text);

    try {
      const composerKind = isSuggestNote
        ? "internal_note"
        : (getComposerClassification(activeEditor).kind || "public_reply");
      const ticketContext = extractTicketContextFromDocument(document, {
        activeEditor,
        draftText: text
      });
      console.info("[Arbitrip] ticket context", {
        chars: ticketContext.charCount,
        hasMain: ticketContext.hasMain,
        hasSide: ticketContext.hasSide,
        hasBookingDetails: ticketContext.hasBookingDetails,
        bookingIds: ticketContext.bookingIds
      });
      const response = await chrome.runtime.sendMessage({
        type: "OPTIMIZE_DRAFT",
        text,
        mode: isSuggestNote ? "suggest_note" : mode,
        addresseeGenderOverride: getSelectedAddresseeGender(),
        composerKind,
        ticketContext
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Optimization failed.");
      }

      pendingRewrite = {
        ...response.result,
        ticketContextMeta: {
          chars: ticketContext.charCount,
          hasMain: ticketContext.hasMain,
          hasSide: ticketContext.hasSide,
          hasBookingDetails: ticketContext.hasBookingDetails
        }
      };
      lastOriginalText = text;
      showPreview(pendingRewrite);
      if (response.result?.capReached) {
        setStatus("Cap reached", "error");
      } else if (response.result?.degraded) {
        setStatus("Local only", "idle");
      } else {
        setStatus("Preview", "ready");
      }
    } catch (error) {
      setStatus("Failed", "error");
      showError(error.message || "Optimization failed.");
    }
  } finally {
    setBusy(false);
  }
}

function updateToolbarForComposer() {
  const noteOnly = toolbar.querySelectorAll("[data-note-only]");
  const kind = activeEditor ? getComposerClassification(activeEditor).kind : "unsupported";
  const showNote = kind === "internal_note";
  for (const el of noteOnly) {
    const control = el.closest(".arbitrip-helper-tooltip") || el;
    control.hidden = !showNote;
    if (el instanceof HTMLElement) {
      el.hidden = !showNote;
    }
  }
}

function showPreview(result) {
  captureToolbarRect();
  toolbar.hidden = true;
  preview.container.classList.remove("is-not-connected", "is-pre-send-gate", "is-loading");
  setPreviewButtonVisibility({ polish: false, sendAnyway: false, apply: true, rephrase: true });
  preview.error.hidden = true;
  preview.error.textContent = "";
  preview.textarea.disabled = false;
  preview.textarea.value = result.rewrittenText;
  applyTextDirection(preview.textarea, result.rewrittenText, {
    fallbackText: lastOriginalText
  });
  // Configure the gender toggle from the AGENT'S ORIGINAL DRAFT, not from
  // the polished output. The point is to let the agent confirm/correct what
  // gender they intended for the customer. We preserve the agent's choice
  // across calls by only re-inferring when the toggle isn't already set.
  if (preview.genderToggle && !getSelectedAddresseeGender()) {
    configureGenderToggleFromDraft(lastOriginalText || "");
  } else if (preview.genderToggle) {
    // Toggle already has a value (e.g., from a previous polish).
    // Just update its visibility based on the original draft's language.
    const inference = inferAddresseeToggleForDraft(lastOriginalText || "");
    preview.genderToggle.hidden = !inference.visible;
  }
  const flags = result.riskFlags?.length ? ` Risk: ${result.riskFlags.join(", ")}.` : "";
  const model = result.modelTier ? ` Model: ${result.modelTier}.` : "";
  const budget = typeof result.budgetPercentUsed === "number"
    ? ` Monthly quota used: ${result.budgetPercentUsed}%.`
    : "";
  const ctxMeta = result.ticketContextMeta || pendingRewrite?.ticketContextMeta;
  const contextHint = ctxMeta
    ? ` Context: ${ctxMeta.chars || 0} chars${ctxMeta.hasMain ? " · main" : ""}${ctxMeta.hasSide ? " · side" : ""}${ctxMeta.hasBookingDetails ? " · booking" : ""}${!ctxMeta.hasMain && !ctxMeta.hasSide ? " · none (open side panel + main thread)" : ""}.`
    : "";
  preview.meta.textContent = `${result.summary || ""}${flags}${model}${budget}${contextHint}`;
  preview.container.hidden = false;
  updateApplyButtonLabel();
  positionPreview();
  preview.textarea.focus();
}

function updateApplyButtonLabel() {
  const applyBtn = preview.container.querySelector("[data-action='apply'] span:last-child");
  if (!applyBtn) {
    return;
  }
  const kind = activeEditor ? getComposerClassification(activeEditor).kind : "public_reply";
  if (kind === "internal_note") {
    applyBtn.textContent = "Apply to note";
  } else if (kind === "side_conversation") {
    applyBtn.textContent = "Apply to message";
  } else {
    applyBtn.textContent = "Apply to reply";
  }
}

function showError(message) {
  captureToolbarRect();
  toolbar.hidden = true;
  preview.container.classList.remove("is-not-connected", "is-pre-send-gate", "is-loading");
  setPreviewButtonVisibility({ polish: false, sendAnyway: false, apply: false });
  if (preview.genderToggle) preview.genderToggle.hidden = true;
  pendingRewrite = null;
  preview.textarea.disabled = false;
  preview.textarea.value = "";
  applyTextDirection(preview.textarea, "", {
    fallbackText: activeEditor ? getEditorText(activeEditor) : ""
  });
  preview.meta.textContent = "";
  preview.error.textContent = message;
  preview.error.hidden = false;
  preview.container.hidden = false;
  positionPreview();
}

function showNotConnected() {
  captureToolbarRect();
  toolbar.hidden = true;
  pendingRewrite = null;
  preview.container.classList.remove("is-pre-send-gate", "is-loading");
  preview.container.classList.add("is-not-connected");
  setPreviewButtonVisibility({ polish: false, sendAnyway: false, apply: false });
  if (preview.genderToggle) preview.genderToggle.hidden = true;
  preview.textarea.value = "Your account isn't signed in for this browser session. Open the extension Options and sign in with the Arbitrip team password to start polishing replies.";
  preview.textarea.disabled = true;
  applyTextDirection(preview.textarea, "", {
    fallbackText: activeEditor ? getEditorText(activeEditor) : ""
  });
  preview.meta.textContent = "Setup needed before the first polish.";
  preview.error.hidden = true;
  preview.error.textContent = "";
  preview.container.hidden = false;
  positionPreview();
  preview.container.querySelector("[data-action='options']")?.focus();
}

function captureToolbarRect() {
  if (!toolbar.hidden && toolbar.offsetWidth > 0) {
    lastToolbarRect = toolbar.getBoundingClientRect();
  }
}

function positionPreview() {
  if (!activeEditor || preview.container.hidden) {
    return;
  }

  const width = Math.min(540, window.innerWidth - 32);
  preview.container.style.width = `${width}px`;
  preview.container.style.right = "auto";
  preview.container.style.bottom = "auto";

  const previewHeight = preview.container.offsetHeight || 320;

  if (draggedPreviewPosition) {
    const left = clamp(draggedPreviewPosition.left, 8, window.innerWidth - width - 8);
    const top = clamp(draggedPreviewPosition.top, 8, window.innerHeight - previewHeight - 8);
    draggedPreviewPosition = { left, top };
    preview.container.style.left = `${left}px`;
    preview.container.style.top = `${top}px`;
    return;
  }

  if (lastToolbarRect) {
    // Anchor the preview's top-right corner where the pillar's top-right was.
    const top = clamp(lastToolbarRect.top, 12, window.innerHeight - previewHeight - 12);
    const left = clamp(lastToolbarRect.right - width, 12, window.innerWidth - width - 12);
    preview.container.style.top = `${top}px`;
    preview.container.style.left = `${left}px`;
    return;
  }

  const rect = activeEditor.getBoundingClientRect();
  const top = clamp(rect.bottom + 12, 12, window.innerHeight - previewHeight - 12);
  const left = clamp(rect.right - width, 12, window.innerWidth - width - 12);

  preview.container.style.top = `${top}px`;
  preview.container.style.left = `${left}px`;
}

function applyPendingRewrite(text) {
  if (applyInFlight || busy) {
    return;
  }
  if (!activeEditor || !pendingRewrite) {
    return;
  }

  applyInFlight = true;
  try {
    const appliedText = text || pendingRewrite.rewrittenText;
    const aiSuggestion = pendingRewrite.rewrittenText || "";
    const originalDraft = lastOriginalText || "";
    setEditorText(activeEditor, appliedText);
    editorPolishState.set(activeEditor, {
      appliedText,
      appliedAt: Date.now()
    });

    // If the agent edited the AI preview before applying, share that correction
    // with the team so future polishes can learn from it.
    maybeSaveTeamCorrection({
      originalDraft,
      aiSuggestion,
      humanCorrection: appliedText,
      language: pendingRewrite.originalLanguage || null
    });

    pendingRewrite = null;
    closePreview();
    setStatus("Applied", "applied");
  } finally {
    applyInFlight = false;
  }
}

function maybeSaveTeamCorrection({ originalDraft, aiSuggestion, humanCorrection, language }) {
  const suggestion = String(aiSuggestion || "").trim();
  const correction = String(humanCorrection || "").trim();
  if (!suggestion || !correction || suggestion === correction) {
    return;
  }

  chrome.runtime.sendMessage({
    type: "SAVE_CORRECTION",
    originalDraft,
    aiSuggestion: suggestion,
    humanCorrection: correction,
    language
  }).catch(() => {
    // Best-effort: never block apply if the corrections sync fails.
  });
}

function handleDocumentKeydownForSendGate(event) {
  if (!(event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
    return;
  }
  if (Date.now() < allowSendUntil) {
    return;
  }
  if (!shouldGateSendForCurrentEditor()) {
    return;
  }

  event.preventDefault();
  event.stopImmediatePropagation();
  promptPolishBeforeSend();
}

function handleDocumentClickForSendGate(event) {
  if (Date.now() < allowSendUntil) {
    return;
  }
  if (!event.isTrusted) {
    return;
  }
  if (isHelperElement(event.target)) {
    return;
  }
  if (!(event.target instanceof Element)) {
    return;
  }

  const sendTrigger = findSendTrigger(event.target);
  if (!sendTrigger) {
    return;
  }

  if (!shouldGateSendForCurrentEditor()) {
    return;
  }

  event.preventDefault();
  event.stopImmediatePropagation();
  promptPolishBeforeSend();
}

function findSendTrigger(target) {
  const candidate = target.closest("button, [role='button'], [data-test-id*='submit'], [data-test-id*='send'], [data-garden-id*='button']");
  if (!candidate) {
    return null;
  }

  if (candidate.disabled) {
    return null;
  }

  const label = `${candidate.getAttribute("aria-label") || ""} ${candidate.getAttribute("data-test-id") || ""} ${candidate.textContent || ""}`;
  if (!label.trim()) {
    return null;
  }

  if (SEND_LABEL_PATTERN.test(label) || SEND_LABEL_PATTERN_HE.test(label)) {
    return candidate;
  }

  return null;
}

function shouldGateSendForCurrentEditor() {
  const editor = activeEditor && document.contains(activeEditor) ? activeEditor : findFocusedEditor();
  if (!editor) {
    return false;
  }

  // Pre-send polish gate is for customer-facing public replies only.
  const classification = getComposerClassification(editor);
  if (!classification.isSupported || classification.kind !== "public_reply") {
    return false;
  }

  const text = getEditorText(editor).trim();
  if (!text) {
    return false;
  }

  const wordCount = text.split(/\s+/u).length;
  if (wordCount < POLISH_GATE_MIN_WORDS) {
    return false;
  }

  const state = editorPolishState.get(editor);
  if (state && state.appliedText && state.appliedText.trim() === text) {
    return false;
  }

  activeEditor = editor;
  return true;
}

function findFocusedEditor() {
  const focused = document.activeElement;
  if (!(focused instanceof Element)) {
    return null;
  }
  return findEditor(focused);
}

function promptPolishBeforeSend() {
  if (!activeEditor) {
    return;
  }

  toolbar.hidden = false;
  positionToolbar();
  setStatus("Polish first", "error");
  captureToolbarRect();

  preview.container.classList.remove("is-not-connected");
  preview.container.classList.add("is-pre-send-gate");
  setPreviewButtonVisibility({ polish: true, sendAnyway: true, apply: false });
  if (preview.genderToggle) preview.genderToggle.hidden = true;
  preview.error.hidden = true;
  preview.error.textContent = "";
  preview.textarea.disabled = true;
  preview.textarea.value = getEditorText(activeEditor);
  applyTextDirection(preview.textarea, preview.textarea.value, {
    fallbackText: ""
  });
  preview.meta.textContent = "Polish this draft before sending — protects tone, language, and Arbitrip voice.";
  preview.container.hidden = false;
  positionPreview();

  const polishButton = preview.container.querySelector("[data-action='polish-now']");
  if (polishButton) {
    polishButton.focus();
  }
}

async function rephrasePreview() {
  if (busy) {
    return;
  }
  if (!activeEditor) {
    return;
  }
  // Re-run polish from the original draft, not the previously rewritten text,
  // so each rephrase is an independent attempt at the same source. This avoids
  // a polish-of-a-polish that drifts further from the agent's intent.
  const source = lastOriginalText || getEditorText(activeEditor);
  if (!source.trim()) {
    return;
  }

  // Capture the previous polish BEFORE we clear the textarea, so the model
  // can see what it already produced and deliberately diverge from it.
  // Falls back to the textarea's current value if pendingRewrite was cleared.
  const previousRewrittenText = pendingRewrite?.rewrittenText || preview.textarea.value || null;

  // Capture the agent's gender choice from the toggle (if visible). The
  // toggle is left visible during the loading state, but reading the value
  // up-front is simpler than racing against any DOM changes.
  const addresseeGenderOverride = getSelectedAddresseeGender();

  setBusy(true);
  setPreviewButtonVisibility({ polish: false, sendAnyway: false, apply: false, rephrase: false });
  preview.textarea.disabled = true;
  preview.textarea.value = "";
  preview.container.classList.add("is-loading");
  preview.meta.textContent = "Rephrasing…";
  setStatus("Rephrasing", "loading");

  try {
    const composerKind = getComposerClassification(activeEditor).kind || "public_reply";
    const ticketContext = extractTicketContextFromDocument(document, {
      activeEditor,
      draftText: source
    });
    console.info("[Arbitrip] ticket context", {
      chars: ticketContext.charCount,
      hasMain: ticketContext.hasMain,
      hasSide: ticketContext.hasSide,
      hasBookingDetails: ticketContext.hasBookingDetails,
      bookingIds: ticketContext.bookingIds
    });
    const response = await chrome.runtime.sendMessage({
      type: "OPTIMIZE_DRAFT",
      text: source,
      mode: "rephrase",
      previousRewrittenText,
      addresseeGenderOverride,
      composerKind,
      ticketContext
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Rephrase failed.");
    }

    pendingRewrite = {
      ...response.result,
      ticketContextMeta: {
        chars: ticketContext.charCount,
        hasMain: ticketContext.hasMain,
        hasSide: ticketContext.hasSide,
        hasBookingDetails: ticketContext.hasBookingDetails
      }
    };
    showPreview(pendingRewrite);
    if (response.result?.capReached) {
      setStatus("Cap reached", "error");
    } else if (response.result?.degraded) {
      setStatus("Local only", "idle");
    } else {
      setStatus("Preview", "ready");
    }
  } catch (error) {
    setStatus("Failed", "error");
    showError(error.message || "Rephrase failed.");
  } finally {
    setBusy(false);
  }
}

function sendAnyway() {
  // Allow the next click within a short window to bypass the gate.
  allowSendUntil = Date.now() + 4000;
  if (activeEditor) {
    editorPolishState.set(activeEditor, {
      appliedText: getEditorText(activeEditor),
      appliedAt: Date.now(),
      bypassed: true
    });
  }
  preview.container.classList.remove("is-pre-send-gate");
  closePreview();
  setStatus("Sending as-is", "idle");
}

function undoActive() {
  if (!activeEditor || !lastOriginalText) {
    setStatus("No undo", "idle");
    return;
  }

  setEditorText(activeEditor, lastOriginalText);
  setStatus("Restored", "applied");
}

function applyTextDirection(element, text, options = {}) {
  if (!element) {
    return;
  }

  const detection = detectLanguage(text, options.fallbackText || "");
  element.dir = detection.direction;
  element.lang = detection.language;
  element.dataset.language = detection.language;

  // The browser's native spellchecker picks its dictionary from `lang`. By
  // tagging the right BCP-47 code, words in English/Spanish/French/etc. get
  // checked against their own dictionary instead of being flagged as English
  // typos. Scripts without a built-in dictionary on most installs (Hebrew,
  // Arabic) skip spellcheck entirely so users don't see every word marked red.
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    element.spellcheck = detection.spellcheck;
  }
}

// Use explicit \uXXXX escapes here. The character-class form (with literal
// Hebrew code points in the source) is fragile: any tool that re-encodes the
// file (Prettier, copy-paste through a non-UTF-8 editor) can break Hebrew
// detection silently. Mirrors HEBREW_LETTER_PATTERN at the top of the file.
const HEBREW_LETTER_GLOBAL = /[\u0590-\u05ff]/gu;
const LATIN_LETTER_GLOBAL = /[a-z]/giu;

function detectLanguage(text, fallbackText) {
  if (spellcheckLanguagePreference === "he") {
    return { language: "he", direction: "rtl", spellcheck: false };
  }
  if (spellcheckLanguagePreference === "en") {
    return { language: "en", direction: "ltr", spellcheck: true };
  }

  const sample = String(text || "").trim() || String(fallbackText || "").trim();
  if (!sample) {
    return { language: "en", direction: "ltr", spellcheck: true };
  }

  const hebrewCount = (sample.match(HEBREW_LETTER_GLOBAL) || []).length;
  const latinCount = (sample.match(LATIN_LETTER_GLOBAL) || []).length;

  // Hebrew if at least one Hebrew letter and Hebrew dominates the Latin count.
  // Tie goes to Hebrew so a few stray Latin tokens (URLs, proper nouns) inside
  // Hebrew text don't flip the dictionary back to English.
  if (hebrewCount > 0 && hebrewCount >= latinCount) {
    return { language: "he", direction: "rtl", spellcheck: false };
  }

  return { language: "en", direction: "ltr", spellcheck: true };
}

function isHebrewText(text) {
  return HEBREW_LETTER_PATTERN.test(String(text || ""));
}

function setStatus(text, state = "idle") {
  const status = toolbar.querySelector(".arbitrip-helper-status");
  const statusText = toolbar.querySelector(".arbitrip-helper-status-text");
  toolbar.dataset.statusState = state;
  if (status) {
    status.dataset.state = state;
    status.title = text;
  }

  if (statusText) {
    statusText.textContent = text;
  }
}

async function refreshProviderState() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "GET_PROVIDER_STATUS" });
    providerConnected = Boolean(response?.providerStatus?.anthropic?.connected);
  } catch {
    providerConnected = false;
  }
  applyProviderStateToToolbar();
}

function applyProviderStateToToolbar() {
  if (toolbar.hidden) {
    return;
  }
  const polishButton = toolbar.querySelector("[data-mode='optimize']");
  if (polishButton) {
    polishButton.dataset.connected = providerConnected ? "true" : "false";
    // Don't use aria-disabled here. The button is interactive in both states:
    // when connected it polishes, when disconnected it opens Options. Setting
    // aria-disabled would tell screen readers the button does nothing, which
    // is wrong. Use aria-label to describe the actual behavior instead.
    polishButton.removeAttribute("aria-disabled");
    polishButton.setAttribute(
      "aria-label",
      providerConnected ? "Polish reply" : "Open Options to sign in to your account"
    );
    polishButton.removeAttribute("title");
    const tooltipHost = polishButton.closest(".arbitrip-helper-tooltip");
    if (tooltipHost) {
      tooltipHost.dataset.tooltip = providerConnected
        ? "Polish reply"
        : "Account signed out · click to sign in";
      tooltipHost.dataset.tooltipState = providerConnected ? "primary" : "warning";
    }
  }
  if (!providerConnected) {
    setStatus("Setup", "error");
  } else if (toolbar.dataset.statusState !== "loading") {
    setStatus("Ready", "idle");
  }
}

async function loadTheme() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "GET_SETTINGS" });
    const theme = response?.settings?.theme || "system";
    const resolvedTheme = resolveTheme(theme);
    toolbar.dataset.theme = resolvedTheme;
    toolbar.dataset.themePreference = theme;
    preview.container.dataset.theme = resolvedTheme;
    preview.container.dataset.themePreference = theme;
    spellcheckLanguagePreference = response?.settings?.spellcheckLanguage || "auto";
    refreshPreviewLanguage();
  } catch {
    const resolvedTheme = resolveTheme("system");
    toolbar.dataset.theme = resolvedTheme;
    preview.container.dataset.theme = resolvedTheme;
  }
}

function refreshPreviewLanguage() {
  if (!preview.textarea) {
    return;
  }
  applyTextDirection(preview.textarea, preview.textarea.value, {
    fallbackText: activeEditor ? getEditorText(activeEditor) : ""
  });
}

function resolveTheme(theme) {
  if (theme === "light" || theme === "dark") {
    return theme;
  }

  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
