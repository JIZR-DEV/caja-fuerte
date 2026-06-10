// ===================================
// CAJA FUERTE - Share / Import UI (ES module)
//
// Builds its own overlay DOM appended to document.body and injects its own
// <style> element (via textContent, never innerHTML). All nodes are created
// via document.createElement and populated through textContent / attributes.
//
// Public API (frozen by contract Section 7):
//   - openShareDialog(link)   link = { url, title, cipher }
//   - openImportDialog()
// ===================================

import { createShareToken, parseShareToken, generatePassphrase } from '../vault/share.js';
import { qrcode } from './qrcode.js';
import { t } from './i18n.js';

// ---- Shared style injection -----------------------------------------------

const STYLE_ID = 'cf-shareui-style';

const STYLE_TEXT = `
.cf-share-overlay {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
  padding: 16px;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.cf-share-dialog {
  background: var(--bg-primary, #1e1e24);
  color: var(--text-primary, #f2f2f5);
  width: 100%;
  max-width: 360px;
  max-height: 92vh;
  overflow-y: auto;
  border-radius: 12px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
  padding: 18px;
  box-sizing: border-box;
}
.cf-share-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  gap: 8px;
}
.cf-share-title {
  font-size: 15px;
  font-weight: 600;
  margin: 0;
}
.cf-share-close {
  background: transparent;
  border: none;
  color: var(--text-primary, #f2f2f5);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 6px;
}
.cf-share-close:hover { background: rgba(255, 255, 255, 0.1); }
.cf-share-field { margin-bottom: 14px; }
.cf-share-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 6px;
  color: var(--text-secondary, #c4c4cc);
}
.cf-share-input,
.cf-share-textarea {
  width: 100%;
  box-sizing: border-box;
  background: var(--bg-secondary, #2a2a32);
  color: var(--text-primary, #f2f2f5);
  border: 1px solid var(--border, #44444c);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
  font-family: inherit;
}
.cf-share-input[readonly] { opacity: 0.92; }
.cf-share-textarea {
  resize: vertical;
  min-height: 72px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  word-break: break-all;
}
.cf-share-token {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  word-break: break-all;
}
.cf-share-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
.cf-share-row .cf-share-input,
.cf-share-row .cf-share-textarea { flex: 1; }
.cf-share-btn {
  background: var(--accent, #4f7cff);
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
}
.cf-share-btn:hover { filter: brightness(1.08); }
.cf-share-btn.secondary {
  background: var(--bg-secondary, #2a2a32);
  color: var(--text-primary, #f2f2f5);
  border: 1px solid var(--border, #44444c);
}
.cf-share-btn-block { width: 100%; }
.cf-share-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 6px;
}
.cf-share-actions .cf-share-btn { flex: 1; min-width: 96px; }
.cf-share-hint {
  font-size: 11px;
  color: var(--text-secondary, #c4c4cc);
  line-height: 1.4;
  margin-top: 10px;
}
.cf-share-error {
  font-size: 12px;
  color: var(--danger, #ff6b6b);
  margin-top: 8px;
  min-height: 1em;
}
.cf-share-qr-wrap {
  display: flex;
  justify-content: center;
  margin: 12px 0;
}
.cf-share-qr-wrap canvas {
  background: #fff;
  border-radius: 8px;
  image-rendering: pixelated;
  max-width: 100%;
  height: auto;
}
.cf-share-preview {
  background: var(--bg-secondary, #2a2a32);
  border: 1px solid var(--border, #44444c);
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.cf-share-preview-title {
  font-size: 13px;
  font-weight: 600;
  margin: 0 0 4px;
  word-break: break-word;
}
.cf-share-preview-url {
  font-size: 12px;
  color: var(--text-secondary, #c4c4cc);
  margin: 0;
  word-break: break-all;
}
.cf-share-hidden { display: none !important; }
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLE_TEXT;
  document.head.appendChild(style);
}

// ---- Small DOM helpers -----------------------------------------------------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// Only http(s) URLs are safe to store/open; reject scriptable schemes.
function isHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function buildOverlay(titleText) {
  ensureStyle();

  const overlay = el('div', 'cf-share-overlay');
  const dialog = el('div', 'cf-share-dialog');

  const header = el('div', 'cf-share-header');
  const title = el('h2', 'cf-share-title', titleText);
  const closeBtn = el('button', 'cf-share-close');
  closeBtn.type = 'button';
  closeBtn.textContent = '×'; // ×
  closeBtn.setAttribute('aria-label', t('shareClose', 'Close'));

  header.appendChild(title);
  header.appendChild(closeBtn);
  dialog.appendChild(header);
  overlay.appendChild(dialog);

  function close() {
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    document.removeEventListener('keydown', onKey, true);
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  closeBtn.addEventListener('click', close);
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKey, true);

  document.body.appendChild(overlay);

  return { overlay, dialog, close };
}

// ---- QR rendering (CSP-safe canvas) ---------------------------------------

/**
 * Render `text` as a QR code onto `canvas` by looping the module grid and
 * drawing each dark module with fillRect (no innerHTML, no data URLs).
 * Tries ECC 'M' first; on capacity overflow retries with ECC 'L'.
 * Returns true on success, false if the text cannot be encoded at all.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {string} text
 * @returns {boolean}
 */
function renderQrToCanvas(canvas, text) {
  const levels = ['M', 'L'];
  for (let i = 0; i < levels.length; i++) {
    try {
      const qr = qrcode(0, levels[i]); // typeNumber 0 -> auto-fit
      qr.addData(text, 'Byte');
      qr.make();

      const count = qr.getModuleCount();
      const quiet = 4; // quiet-zone modules on each side
      const cell = 4; // device pixels per module
      const size = (count + quiet * 2) * cell;

      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      // White background (includes quiet zone).
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);

      // Dark modules.
      ctx.fillStyle = '#000000';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(
              (c + quiet) * cell,
              (r + quiet) * cell,
              cell,
              cell
            );
          }
        }
      }
      return true;
    } catch (_err) {
      // Capacity overflow (the vendored encoder throws a string) or other
      // encode failure: fall through and retry with a lower ECC level.
    }
  }
  return false;
}

// ---- Share dialog ----------------------------------------------------------

// Entry types a share token may carry. Unknown/missing -> 'link' (v1 tokens).
function shareEntryType(type) {
  return type === 'note' || type === 'password' ? type : 'link';
}

/**
 * Open the "Share (encrypted)" dialog for a single entry (link/note/password).
 * @param {{type?:string, url:string, title:string, body?:string, username?:string, cipher?:string}} link
 */
export function openShareDialog(link) {
  const safeLink = link || {};
  const { dialog } = buildOverlay(t('shareTitle', 'Share link (encrypted)'));

  // --- Passphrase (editable, pre-generated) ---
  const passField = el('div', 'cf-share-field');
  const passLabel = el('label', 'cf-share-label', t('sharePassphraseLabel', 'Passphrase (share separately)'));
  const passInputId = 'cf-share-pass-' + Date.now();
  passLabel.setAttribute('for', passInputId);
  const passInput = el('input', 'cf-share-input');
  passInput.type = 'text';
  passInput.id = passInputId;
  passInput.value = generatePassphrase();
  passField.appendChild(passLabel);
  passField.appendChild(passInput);
  dialog.appendChild(passField);

  // --- Generate button ---
  const genBtn = el('button', 'cf-share-btn cf-share-btn-block', t('shareGenerate', 'Generate code'));
  genBtn.type = 'button';
  dialog.appendChild(genBtn);

  // --- Error line ---
  const errorLine = el('div', 'cf-share-error');
  errorLine.setAttribute('role', 'alert');
  dialog.appendChild(errorLine);

  // --- Result block (hidden until generated) ---
  const result = el('div', 'cf-share-hidden');

  const tokenField = el('div', 'cf-share-field');
  const tokenLabel = el('label', 'cf-share-label', t('shareTokenLabel', 'Share code'));
  const tokenRow = el('div', 'cf-share-row');
  const tokenInput = el('textarea', 'cf-share-textarea cf-share-token');
  tokenInput.readOnly = true;
  tokenInput.setAttribute('aria-label', t('shareTokenLabel', 'Share code'));
  const copyBtn = el('button', 'cf-share-btn secondary', t('shareCopyToken', 'Copy code'));
  copyBtn.type = 'button';
  tokenRow.appendChild(tokenInput);
  tokenRow.appendChild(copyBtn);
  tokenField.appendChild(tokenLabel);
  tokenField.appendChild(tokenRow);
  result.appendChild(tokenField);

  // QR canvas
  const qrWrap = el('div', 'cf-share-qr-wrap');
  const canvas = el('canvas');
  canvas.setAttribute('aria-label', t('shareTokenLabel', 'Share code'));
  qrWrap.appendChild(canvas);
  result.appendChild(qrWrap);

  // Download QR
  const downloadBtn = el('button', 'cf-share-btn secondary cf-share-btn-block', t('shareDownloadQr', 'Download QR'));
  downloadBtn.type = 'button';
  result.appendChild(downloadBtn);

  // Hint
  const hint = el('div', 'cf-share-hint',
    t('shareHint', 'The recipient needs this code AND the passphrase. Send them through different channels.'));
  result.appendChild(hint);

  dialog.appendChild(result);

  // --- Behaviour ---

  let qrAvailable = false;

  async function generate() {
    errorLine.textContent = '';
    const passphrase = passInput.value;
    if (!passphrase) {
      errorLine.textContent = t('errEnterPassword', 'Please enter a password');
      return;
    }

    genBtn.disabled = true;
    try {
      const token = await createShareToken(
        {
          v: 1,
          type: shareEntryType(safeLink.type),
          url: safeLink.url || '',
          title: safeLink.title || '',
          body: safeLink.body || '',
          username: safeLink.username || '',
          cipher: safeLink.cipher || 'none'
        },
        passphrase
      );

      tokenInput.value = token;
      result.classList.remove('cf-share-hidden');

      qrAvailable = renderQrToCanvas(canvas, token);
      if (qrAvailable) {
        qrWrap.classList.remove('cf-share-hidden');
        downloadBtn.classList.remove('cf-share-hidden');
      } else {
        // Capacity overflow even at ECC 'L': show token text only.
        qrWrap.classList.add('cf-share-hidden');
        downloadBtn.classList.add('cf-share-hidden');
      }
    } catch (_err) {
      errorLine.textContent = t('importError', 'Incorrect passphrase or invalid code');
    } finally {
      genBtn.disabled = false;
    }
  }

  async function copyToken() {
    try {
      await navigator.clipboard.writeText(tokenInput.value);
      const original = copyBtn.textContent;
      copyBtn.textContent = t('toastCopied', 'URL copied to clipboard');
      setTimeout(() => { copyBtn.textContent = original; }, 1200);
    } catch (_err) {
      // Fallback: select the text so the user can copy manually.
      tokenInput.focus();
      tokenInput.select();
    }
  }

  function downloadQr() {
    if (!qrAvailable) return;
    let dataUrl;
    try {
      dataUrl = canvas.toDataURL('image/png');
    } catch (_err) {
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'caja-fuerte-share.png';
    document.body.appendChild(a);
    a.click();
    if (a.parentNode) a.parentNode.removeChild(a);
  }

  genBtn.addEventListener('click', generate);
  copyBtn.addEventListener('click', copyToken);
  downloadBtn.addEventListener('click', downloadQr);

  passInput.focus();
  passInput.select();
}

// ---- Import dialog ---------------------------------------------------------

/**
 * Open the "Open a shared link" dialog: decode a CF1 token with a passphrase,
 * preview the link, then add it to the vault or open it.
 * @param {{onAdded?: (entry: Object) => void}} [options] - onAdded fires after
 *   the worker confirms the entry was stored, so the caller can refresh its list.
 */
export function openImportDialog(options = {}) {
  const { dialog, close } = buildOverlay(t('importTitle', 'Open a shared link'));

  // --- Token textarea ---
  const tokenField = el('div', 'cf-share-field');
  const tokenLabel = el('label', 'cf-share-label', t('importTokenLabel', 'Share code'));
  const tokenInputId = 'cf-import-token-' + Date.now();
  tokenLabel.setAttribute('for', tokenInputId);
  const tokenInput = el('textarea', 'cf-share-textarea');
  tokenInput.id = tokenInputId;
  tokenInput.setAttribute('placeholder', 'CF1.');
  tokenField.appendChild(tokenLabel);
  tokenField.appendChild(tokenInput);
  dialog.appendChild(tokenField);

  // --- Passphrase input ---
  const passField = el('div', 'cf-share-field');
  const passLabel = el('label', 'cf-share-label', t('importPassphraseLabel', 'Passphrase'));
  const passInputId = 'cf-import-pass-' + Date.now();
  passLabel.setAttribute('for', passInputId);
  const passInput = el('input', 'cf-share-input');
  passInput.type = 'text';
  passInput.id = passInputId;
  passField.appendChild(passLabel);
  passField.appendChild(passInput);
  dialog.appendChild(passField);

  // --- Decode button ---
  const decodeBtn = el('button', 'cf-share-btn cf-share-btn-block', t('importDecode', 'Decode'));
  decodeBtn.type = 'button';
  dialog.appendChild(decodeBtn);

  // --- Error line ---
  const errorLine = el('div', 'cf-share-error');
  errorLine.setAttribute('role', 'alert');
  dialog.appendChild(errorLine);

  // --- Preview block (hidden until decoded) ---
  const preview = el('div', 'cf-share-hidden');

  const previewLabel = el('div', 'cf-share-label', t('importPreview', 'Preview'));
  preview.appendChild(previewLabel);

  const previewCard = el('div', 'cf-share-preview');
  const previewTitle = el('p', 'cf-share-preview-title');
  const previewUrl = el('p', 'cf-share-preview-url');
  previewCard.appendChild(previewTitle);
  previewCard.appendChild(previewUrl);
  preview.appendChild(previewCard);

  const previewActions = el('div', 'cf-share-actions');
  const addBtn = el('button', 'cf-share-btn', t('importAdd', 'Add to vault'));
  addBtn.type = 'button';
  const openBtn = el('button', 'cf-share-btn secondary', t('importOpen', 'Open'));
  openBtn.type = 'button';
  previewActions.appendChild(addBtn);
  previewActions.appendChild(openBtn);
  preview.appendChild(previewActions);

  dialog.appendChild(preview);

  // --- Behaviour ---

  let decoded = null; // { type, url, title, body, username, cipher }

  async function decode() {
    errorLine.textContent = '';
    preview.classList.add('cf-share-hidden');
    decoded = null;

    const token = (tokenInput.value || '').trim();
    const passphrase = passInput.value;

    if (!token || !passphrase) {
      errorLine.textContent = t('importError', 'Incorrect passphrase or invalid code');
      return;
    }

    decodeBtn.disabled = true;
    try {
      const payload = await parseShareToken(token, passphrase);
      decoded = {
        type: shareEntryType(payload.type),
        url: typeof payload.url === 'string' ? payload.url : '',
        title: typeof payload.title === 'string' ? payload.title : '',
        body: typeof payload.body === 'string' ? payload.body : '',
        username: typeof payload.username === 'string' ? payload.username : '',
        cipher: payload.cipher || 'none'
      };
      previewTitle.textContent = decoded.title || decoded.url || '';
      // Preview line: link -> URL; note -> first line; password -> mask only
      // (the shared secret is never previewed in clear text).
      if (decoded.type === 'password') {
        previewUrl.textContent = decoded.username ? decoded.username + ' · ••••••••' : '••••••••';
      } else if (decoded.type === 'note') {
        previewUrl.textContent = (decoded.body.split('\n').find((l) => l.trim()) || '').slice(0, 80);
      } else {
        previewUrl.textContent = decoded.url || '';
      }
      // "Open" only makes sense for links.
      openBtn.classList.toggle('cf-share-hidden', decoded.type !== 'link');
      preview.classList.remove('cf-share-hidden');
    } catch (_err) {
      errorLine.textContent = t('importError', 'Incorrect passphrase or invalid code');
    } finally {
      decodeBtn.disabled = false;
    }
  }

  function addToVault() {
    if (!decoded) return;
    // Links (and a password's optional site URL) must be http(s); the worker
    // enforces this too.
    if (decoded.type === 'link' && !isHttpUrl(decoded.url)) {
      errorLine.textContent = t('importError', 'Incorrect passphrase or invalid code');
      return;
    }
    if (decoded.type === 'password' && decoded.url && !isHttpUrl(decoded.url)) {
      decoded.url = '';
    }
    errorLine.textContent = '';
    addBtn.disabled = true;
    try {
      chrome.runtime.sendMessage({
        action: 'addEntry',
        entry: {
          type: decoded.type,
          url: decoded.url,
          title: decoded.title,
          body: decoded.body,
          username: decoded.username,
          cipher: decoded.cipher || 'none'
        }
      }, (response) => {
        addBtn.disabled = false;
        const failed = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) ||
          !response || !response.success;
        if (failed) {
          // Keep the dialog open so the failure is visible (e.g. the vault
          // auto-locked, or the shared entry is invalid).
          errorLine.textContent = (response && response.error) ||
            t('errActionFailed', 'The action could not be completed');
          return;
        }
        if (typeof options.onAdded === 'function') {
          options.onAdded(response.entry || response.link || null);
        }
        close();
      });
    } catch (_err) {
      // Messaging unavailable outside the extension context.
      addBtn.disabled = false;
      errorLine.textContent = t('errActionFailed', 'The action could not be completed');
    }
  }

  function openLink() {
    if (!decoded || decoded.type !== 'link' || !decoded.url) return;
    // A token is attacker-authored; never navigate to a non-http(s) scheme.
    if (!isHttpUrl(decoded.url)) {
      errorLine.textContent = t('importError', 'Incorrect passphrase or invalid code');
      return;
    }
    try {
      chrome.tabs.create({ url: decoded.url });
    } catch (_err) {
      try {
        window.open(decoded.url, '_blank', 'noopener');
      } catch (_err2) {
        // Nothing else to do.
      }
    }
  }

  decodeBtn.addEventListener('click', decode);
  addBtn.addEventListener('click', addToVault);
  openBtn.addEventListener('click', openLink);

  tokenInput.focus();
}
