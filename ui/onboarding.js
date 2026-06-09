// ui/onboarding.js — first-run onboarding wizard (owned by this module).
// Builds a full-screen overlay appended to document.body, injects its own
// <style> element (textContent only, no innerHTML), and builds every node via
// createElement/textContent. Imports t() from i18n.js for all strings.

import { t } from "./i18n.js";
import { attachStrengthMeter } from "./strength.js";

// state.setupComplete is derived from whether the real vault slot exists.
export function needsOnboarding(state) {
  return !state.setupComplete;
}

const STYLE_ID = "cf-onboarding-style";

const CSS = `
.cf-ob-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  background: var(--bg-primary, #0d1117);
  color: var(--text-primary, #e6edf3);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
  animation: cf-ob-fade 0.18s ease;
}
@keyframes cf-ob-fade { from { opacity: 0; } to { opacity: 1; } }
.cf-ob-body {
  flex: 1;
  overflow-y: auto;
  padding: 28px 24px 8px;
}
.cf-ob-body::-webkit-scrollbar { width: 6px; }
.cf-ob-body::-webkit-scrollbar-thumb {
  background: var(--bg-tertiary, #21262d);
  border-radius: 3px;
}
.cf-ob-icon {
  width: 56px;
  height: 56px;
  color: var(--accent, #58a6ff);
  margin: 0 auto 16px;
  display: block;
  filter: drop-shadow(0 0 10px rgba(88, 166, 255, 0.3));
}
.cf-ob-title {
  font-size: 22px;
  font-weight: 600;
  text-align: center;
  margin-bottom: 10px;
  background: linear-gradient(135deg, var(--text-primary, #e6edf3), var(--accent, #58a6ff));
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
.cf-ob-sub {
  font-size: 13px;
  color: var(--text-secondary, #8b949e);
  text-align: center;
  line-height: 1.5;
  margin-bottom: 22px;
}
.cf-ob-features {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cf-ob-feature {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  background: var(--bg-secondary, #161b22);
  border: 1px solid var(--border, #30363d);
  border-radius: var(--radius, 8px);
}
.cf-ob-feature .cf-ob-dot {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--accent, #58a6ff);
}
.cf-ob-feature .cf-ob-dot svg { width: 18px; height: 18px; }
.cf-ob-feature span {
  font-size: 13px;
  color: var(--text-primary, #e6edf3);
  line-height: 1.4;
}
.cf-ob-field { margin-bottom: 14px; }
.cf-ob-field label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary, #8b949e);
  margin-bottom: 6px;
}
.cf-ob-field input {
  width: 100%;
  padding: 10px 12px;
  font-size: 14px;
  background: var(--bg-tertiary, #21262d);
  border: 1px solid var(--border, #30363d);
  border-radius: var(--radius, 8px);
  color: var(--text-primary, #e6edf3);
  outline: none;
  transition: 0.2s ease;
}
.cf-ob-field input:focus {
  border-color: var(--accent, #58a6ff);
  box-shadow: 0 0 0 3px rgba(88, 166, 255, 0.15);
}
.cf-ob-field input::placeholder { color: var(--text-muted, #6e7681); }
.cf-ob-field input.cf-ob-invalid {
  border-color: var(--danger, #f85149);
}
.cf-ob-error {
  font-size: 12px;
  color: var(--danger, #f85149);
  margin-top: 6px;
  min-height: 16px;
  text-align: center;
}
.cf-ob-cards {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cf-ob-card {
  padding: 12px 14px;
  background: var(--bg-secondary, #161b22);
  border: 1px solid var(--border, #30363d);
  border-radius: var(--radius, 8px);
}
.cf-ob-card-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #e6edf3);
  margin-bottom: 4px;
}
.cf-ob-card-body {
  font-size: 12px;
  color: var(--text-secondary, #8b949e);
  line-height: 1.4;
}
.cf-ob-dots {
  display: flex;
  gap: 6px;
  justify-content: center;
  padding: 12px 0 4px;
}
.cf-ob-pip {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--bg-hover, #30363d);
  transition: 0.2s ease;
}
.cf-ob-pip.cf-ob-active {
  background: var(--accent, #58a6ff);
  width: 18px;
  border-radius: 4px;
}
.cf-ob-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px 16px;
  border-top: 1px solid var(--border, #30363d);
  background: var(--bg-secondary, #161b22);
}
.cf-ob-spacer { flex: 1; }
.cf-ob-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 11px 18px;
  font-size: 14px;
  font-weight: 500;
  border-radius: var(--radius, 8px);
  cursor: pointer;
  transition: 0.2s ease;
  border: 1px solid transparent;
  white-space: nowrap;
}
.cf-ob-btn:active { transform: scale(0.98); }
.cf-ob-btn-primary {
  background: var(--accent, #58a6ff);
  color: #fff;
}
.cf-ob-btn-primary:hover { background: var(--accent-hover, #79b8ff); }
.cf-ob-btn-primary:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
}
.cf-ob-btn-ghost {
  background: transparent;
  color: var(--text-secondary, #8b949e);
  border-color: var(--border, #30363d);
}
.cf-ob-btn-ghost:hover {
  background: var(--bg-hover, #30363d);
  color: var(--text-primary, #e6edf3);
}
`;

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

// Minimal inline SVG factory (CSP-safe; no innerHTML).
function svg(paths, opts = {}) {
  const ns = "http://www.w3.org/2000/svg";
  const el = document.createElementNS(ns, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("fill", "none");
  el.setAttribute("stroke", "currentColor");
  el.setAttribute("stroke-width", opts.width || "2");
  el.setAttribute("stroke-linecap", "round");
  el.setAttribute("stroke-linejoin", "round");
  for (const p of paths) {
    const node = document.createElementNS(ns, p.tag);
    for (const [k, v] of Object.entries(p.attrs)) node.setAttribute(k, v);
    el.appendChild(node);
  }
  return el;
}

const ICON_LOCK = [
  { tag: "rect", attrs: { x: "3", y: "11", width: "18", height: "11", rx: "2", ry: "2" } },
  { tag: "circle", attrs: { cx: "12", cy: "16", r: "1" } },
  { tag: "path", attrs: { d: "M7 11V7a5 5 0 0 1 10 0v4" } },
];
const ICON_USERX = [
  { tag: "path", attrs: { d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" } },
  { tag: "circle", attrs: { cx: "9", cy: "7", r: "4" } },
  { tag: "line", attrs: { x1: "17", y1: "8", x2: "22", y2: "13" } },
  { tag: "line", attrs: { x1: "22", y1: "8", x2: "17", y2: "13" } },
];
const ICON_CLOCK = [
  { tag: "circle", attrs: { cx: "12", cy: "12", r: "9" } },
  { tag: "polyline", attrs: { points: "12 7 12 12 15 14" } },
];
const ICON_SHARE = [
  { tag: "circle", attrs: { cx: "18", cy: "5", r: "3" } },
  { tag: "circle", attrs: { cx: "6", cy: "12", r: "3" } },
  { tag: "circle", attrs: { cx: "18", cy: "19", r: "3" } },
  { tag: "line", attrs: { x1: "8.6", y1: "13.5", x2: "15.4", y2: "17.5" } },
  { tag: "line", attrs: { x1: "15.4", y1: "6.5", x2: "8.6", y2: "10.5" } },
];
const ICON_HIDE = [
  { tag: "path", attrs: { d: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" } },
  { tag: "line", attrs: { x1: "1", y1: "1", x2: "23", y2: "23" } },
];

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

// startOnboarding — runs the 5-step first-run wizard. Calls onComplete() at the
// end. Sends chrome.runtime.sendMessage to create the real slot (and optional
// decoy) before finishing.
export async function startOnboarding({ onComplete }) {
  injectStyle();

  const overlay = el("div", "cf-ob-overlay");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  const body = el("div", "cf-ob-body");
  const footer = el("div", "cf-ob-footer");
  overlay.appendChild(body);
  overlay.appendChild(footer);
  document.body.appendChild(overlay);

  const TOTAL = 5;
  let step = 1;
  // Captured across steps.
  let masterPw = "";

  function send(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (resp) => {
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(resp || { success: false, error: "No response" });
        });
      } catch (e) {
        resolve({ success: false, error: String(e && e.message ? e.message : e) });
      }
    });
  }

  function pips() {
    const wrap = el("div", "cf-ob-dots");
    for (let i = 1; i <= TOTAL; i++) {
      const pip = el("div", "cf-ob-pip" + (i === step ? " cf-ob-active" : ""));
      wrap.appendChild(pip);
    }
    return wrap;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function featureRow(iconPaths, textKey, fallback) {
    const row = el("div", "cf-ob-feature");
    const dot = el("div", "cf-ob-dot");
    dot.appendChild(svg(iconPaths));
    row.appendChild(dot);
    row.appendChild(el("span", null, t(textKey, fallback)));
    return row;
  }

  function card(titleKey, titleFb, bodyKey, bodyFb) {
    const c = el("div", "cf-ob-card");
    c.appendChild(el("div", "cf-ob-card-title", t(titleKey, titleFb)));
    c.appendChild(el("div", "cf-ob-card-body", t(bodyKey, bodyFb)));
    return c;
  }

  function field(labelKey, labelFb, placeholderKey, placeholderFb) {
    const f = el("div", "cf-ob-field");
    const lab = el("label", null, t(labelKey, labelFb));
    const input = document.createElement("input");
    input.type = "password";
    input.autocomplete = "new-password";
    input.placeholder = t(placeholderKey, placeholderFb);
    f.appendChild(lab);
    f.appendChild(input);
    return { wrap: f, input };
  }

  function btn(cls, labelKey, labelFb, onClick) {
    const b = el("button", "cf-ob-btn " + cls, t(labelKey, labelFb));
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  function finish() {
    overlay.remove();
    if (typeof onComplete === "function") onComplete();
  }

  function render() {
    clear(body);
    clear(footer);

    if (step === 1) renderWelcome();
    else if (step === 2) renderMaster();
    else if (step === 3) renderDecoy();
    else if (step === 4) renderTour();
    else renderFinish();
  }

  // ---- Step 1: welcome + 4 feature blurbs ----
  function renderWelcome() {
    body.appendChild(svg(ICON_LOCK)).classList.add("cf-ob-icon");
    body.appendChild(el("div", "cf-ob-title", t("obWelcomeTitle", "Welcome to Caja Fuerte")));
    body.appendChild(el("div", "cf-ob-sub", t("obWelcomeBody",
      "An encrypted vault for your private links. AES-256-GCM, stored only on this device, no tracking.")));

    const feats = el("div", "cf-ob-features");
    feats.appendChild(featureRow(ICON_USERX, "obFeatureDecoy", "Decoy password for when you are forced to unlock"));
    feats.appendChild(featureRow(ICON_CLOCK, "obFeatureExpire", "Links that auto-expire by date or after N opens"));
    feats.appendChild(featureRow(ICON_SHARE, "obFeatureShare", "Share a link encrypted, with no server"));
    feats.appendChild(featureRow(ICON_HIDE, "obFeatureLock", "Hide an entry until a date you choose"));
    body.appendChild(feats);
    body.appendChild(pips());

    footer.appendChild(el("div", "cf-ob-spacer"));
    footer.appendChild(btn("cf-ob-btn-primary", "obNext", "Next", () => { step = 2; render(); }));
  }

  // ---- Step 2: create master password + confirm ----
  function renderMaster() {
    body.appendChild(el("div", "cf-ob-title", t("obSetMasterTitle", "Create your master password")));
    body.appendChild(el("div", "cf-ob-sub", t("obSetMasterBody",
      "This encrypts everything. There is no recovery if you forget it.")));

    const pw = field("obMasterPlaceholder", "Master password", "obMasterPlaceholder", "Master password");
    const cf = field("obMasterConfirm", "Confirm password", "obMasterConfirm", "Confirm password");
    body.appendChild(pw.wrap);
    // Live strength feedback (informative only - the 8-char minimum still rules).
    attachStrengthMeter(pw.input);
    body.appendChild(cf.wrap);
    const err = el("div", "cf-ob-error", "");
    body.appendChild(err);
    body.appendChild(pips());

    if (masterPw) { pw.input.value = masterPw; cf.input.value = masterPw; }

    const clearErr = () => {
      err.textContent = "";
      pw.input.classList.remove("cf-ob-invalid");
      cf.input.classList.remove("cf-ob-invalid");
    };
    pw.input.addEventListener("input", clearErr);
    cf.input.addEventListener("input", clearErr);

    const back = btn("cf-ob-btn-ghost", "obBack", "Back", () => { step = 1; render(); });
    const next = btn("cf-ob-btn-primary", "obNext", "Next", async () => {
      const a = pw.input.value;
      const b = cf.input.value;
      if (a.length < 8) {
        err.textContent = t("obWeak", "Use at least 8 characters");
        pw.input.classList.add("cf-ob-invalid");
        pw.input.focus();
        return;
      }
      if (a !== b) {
        err.textContent = t("obMismatch", "Passwords do not match");
        cf.input.classList.add("cf-ob-invalid");
        cf.input.focus();
        return;
      }
      next.disabled = true;
      // First unlock with no existing real slot CREATES the real slot.
      const resp = await send({ action: "unlock", password: a });
      if (!resp || !resp.success) {
        next.disabled = false;
        err.textContent = (resp && resp.error) ? resp.error
          : t("errIncorrectPassword", "Incorrect password");
        return;
      }
      masterPw = a;
      step = 3;
      render();
    });

    footer.appendChild(back);
    footer.appendChild(el("div", "cf-ob-spacer"));
    footer.appendChild(next);
    pw.input.focus();
  }

  // ---- Step 3: optional decoy password + confirm (skippable) ----
  function renderDecoy() {
    body.appendChild(el("div", "cf-ob-title", t("obDecoyStepTitle", "Set a decoy password (optional)")));
    body.appendChild(el("div", "cf-ob-sub", t("obDecoyStepBody",
      "Opens a separate, innocuous vault if you are ever forced to unlock. You can set this later.")));

    const pw = field("decoyNewLabel", "New decoy password", "decoyNewLabel", "New decoy password");
    const cf = field("decoyConfirmLabel", "Confirm decoy password", "decoyConfirmLabel", "Confirm decoy password");
    body.appendChild(pw.wrap);
    body.appendChild(cf.wrap);
    const err = el("div", "cf-ob-error", "");
    body.appendChild(err);
    body.appendChild(pips());

    const clearErr = () => {
      err.textContent = "";
      pw.input.classList.remove("cf-ob-invalid");
      cf.input.classList.remove("cf-ob-invalid");
    };
    pw.input.addEventListener("input", clearErr);
    cf.input.addEventListener("input", clearErr);

    const back = btn("cf-ob-btn-ghost", "obBack", "Back", () => { step = 2; render(); });
    const skip = btn("cf-ob-btn-ghost", "obSkip", "Skip", () => { step = 4; render(); });
    const next = btn("cf-ob-btn-primary", "obNext", "Next", async () => {
      const a = pw.input.value;
      const b = cf.input.value;
      // Empty = treat as skip.
      if (!a && !b) { step = 4; render(); return; }
      if (a.length < 8) {
        err.textContent = t("obWeak", "Use at least 8 characters");
        pw.input.classList.add("cf-ob-invalid");
        pw.input.focus();
        return;
      }
      if (a !== b) {
        err.textContent = t("decoyMismatch", "Passwords do not match");
        cf.input.classList.add("cf-ob-invalid");
        cf.input.focus();
        return;
      }
      if (a === masterPw) {
        err.textContent = t("decoyEqualReal", "Decoy password must differ from your real password");
        pw.input.classList.add("cf-ob-invalid");
        pw.input.focus();
        return;
      }
      next.disabled = true;
      const resp = await send({
        action: "setDecoyPassword",
        currentPassword: masterPw,
        decoyPassword: a,
      });
      if (!resp || !resp.success) {
        next.disabled = false;
        err.textContent = (resp && resp.error) ? resp.error
          : t("decoyMismatch", "Passwords do not match");
        return;
      }
      step = 4;
      render();
    });

    footer.appendChild(back);
    footer.appendChild(skip);
    footer.appendChild(el("div", "cf-ob-spacer"));
    footer.appendChild(next);
    pw.input.focus();
  }

  // ---- Step 4: quick tour (a few cards) ----
  function renderTour() {
    body.appendChild(el("div", "cf-ob-title", t("obTourTitle", "Quick tour")));

    const cards = el("div", "cf-ob-cards");
    cards.appendChild(card(
      "addLinkButton", "Add link",
      "emptyHint", "Double-click to open · Right-click for more · Ctrl+N to add"));
    cards.appendChild(card(
      "actShare", "Share",
      "shareHint", "The recipient needs this code AND the passphrase. Send them through different channels."));
    cards.appendChild(card(
      "labelExpiry", "Expires on (optional)",
      "labelUnlockAt", "Locked until (optional)"));
    cards.appendChild(card(
      "menuImport", "Import shared link",
      "importTitle", "Open a shared link"));
    cards.appendChild(card(
      "lockButtonTitle", "Lock vault",
      "helpShortcuts", "Ctrl+N add · Ctrl+L lock · Ctrl+F search · ↑/↓ navigate · Enter open · c copy · Del delete"));
    body.appendChild(cards);
    body.appendChild(pips());

    footer.appendChild(btn("cf-ob-btn-ghost", "obBack", "Back", () => { step = 3; render(); }));
    footer.appendChild(el("div", "cf-ob-spacer"));
    footer.appendChild(btn("cf-ob-btn-primary", "obNext", "Next", () => { step = 5; render(); }));
  }

  // ---- Step 5: finish ----
  function renderFinish() {
    body.appendChild(svg(ICON_LOCK)).classList.add("cf-ob-icon");
    body.appendChild(el("div", "cf-ob-title", t("obWelcomeTitle", "Welcome to Caja Fuerte")));
    body.appendChild(el("div", "cf-ob-sub", t("obSetMasterBody",
      "This encrypts everything. There is no recovery if you forget it.")));
    body.appendChild(pips());

    footer.appendChild(btn("cf-ob-btn-ghost", "obBack", "Back", () => { step = 4; render(); }));
    footer.appendChild(el("div", "cf-ob-spacer"));
    footer.appendChild(btn("cf-ob-btn-primary", "obFinish", "Get started", finish));
  }

  render();
}
