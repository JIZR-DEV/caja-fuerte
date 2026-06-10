// ===================================
// CAJA FUERTE - Entry form helpers (ES module)
//
// Owns the per-type behavior of the add/edit modal: which fields are visible
// for link / note / password, reading & filling the form, the local password
// generator and the tags <-> string conversion. Pure DOM + crypto.getRandomValues;
// no vault or messaging logic here.
// ===================================

import { t } from './i18n.js';

export const ENTRY_TYPES = ['link', 'note', 'password'];

// ---- DOM refs (resolved lazily so the module can load before DOMContentLoaded)

function $(id) {
  return document.getElementById(id);
}

function refs() {
  return {
    typeButtons: document.querySelectorAll('#entry-type-select .type-option'),
    urlGroup: $('group-url'),
    urlInput: $('link-url'),
    urlLabel: $('label-url'),
    titleInput: $('link-title'),
    usernameGroup: $('group-username'),
    usernameInput: $('entry-username'),
    secretGroup: $('group-secret'),
    secretInput: $('entry-secret'),
    revealBtn: $('secret-reveal-btn'),
    generateBtn: $('secret-generate-btn'),
    bodyGroup: $('group-body'),
    bodyInput: $('entry-body'),
    tagsInput: $('entry-tags'),
    cipherGroup: $('group-cipher'),
    cipherSelect: $('cipher-select')
  };
}

let currentType = 'link';

export function getFormType() {
  return currentType;
}

/**
 * Show/hide the modal's fields for one entry type and adjust required flags.
 * @param {'link'|'note'|'password'} type
 */
export function setFormType(type) {
  currentType = ENTRY_TYPES.includes(type) ? type : 'link';
  const r = refs();

  r.typeButtons.forEach((btn) => {
    const active = btn.dataset.type === currentType;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const isLink = currentType === 'link';
  const isNote = currentType === 'note';
  const isPassword = currentType === 'password';

  r.urlGroup.classList.toggle('hidden', isNote);
  r.urlInput.required = isLink;
  r.urlLabel.textContent = isPassword
    ? t('labelSiteUrl', 'Site URL (optional)')
    : t('labelUrl', 'URL');

  r.usernameGroup.classList.toggle('hidden', !isPassword);
  r.secretGroup.classList.toggle('hidden', !isPassword);
  r.secretInput.required = isPassword;

  r.bodyGroup.classList.toggle('hidden', !isNote);

  // Display ciphers only make sense for a link's URL text.
  r.cipherGroup.classList.toggle('hidden', !isLink);
}

/**
 * Lock/unlock the type selector (editing never changes an entry's type).
 * @param {boolean} disabled
 */
export function setTypeSelectorDisabled(disabled) {
  refs().typeButtons.forEach((btn) => {
    btn.disabled = disabled;
  });
}

/**
 * Disable/enable every content field (url/title/username/secret/body/tags/
 * cipher). Used when editing a time-locked stub: its content is not available
 * (and must not be overwritten), so only the policy date/limit fields stay
 * editable.
 * @param {boolean} disabled
 */
export function setContentFieldsDisabled(disabled) {
  const r = refs();
  [
    r.urlInput,
    r.titleInput,
    r.usernameInput,
    r.secretInput,
    r.revealBtn,
    r.generateBtn,
    r.bodyInput,
    r.tagsInput,
    r.cipherSelect
  ].forEach((node) => {
    if (node) node.disabled = disabled;
  });
}

/**
 * Read the form into the entryData shape addEntry/updateEntry expect.
 * @returns {{type:string, url:string, title:string, body:string,
 *   username:string, tags:string[], cipher:string}}
 */
export function readForm() {
  const r = refs();
  const type = currentType;
  return {
    type,
    url: type === 'note' ? '' : r.urlInput.value.trim(),
    title: r.titleInput.value.trim(),
    body: type === 'note' ? r.bodyInput.value : (type === 'password' ? r.secretInput.value : ''),
    username: type === 'password' ? r.usernameInput.value.trim() : '',
    tags: parseTags(r.tagsInput.value),
    cipher: type === 'link' ? r.cipherSelect.value : 'none'
  };
}

/**
 * Fill the form from a decrypted entry (edit mode) or reset it (add mode).
 * @param {Object|null} entry
 */
export function fillForm(entry) {
  const r = refs();
  setFormType(entry ? (entry.type || 'link') : 'link');
  r.urlInput.value = entry ? (entry.url || '') : '';
  r.titleInput.value = entry ? (entry.title || '') : '';
  r.bodyInput.value = entry && entry.type === 'note' ? (entry.body || '') : '';
  r.usernameInput.value = entry && entry.type === 'password' ? (entry.username || '') : '';
  r.secretInput.value = entry && entry.type === 'password' ? (entry.body || '') : '';
  r.secretInput.type = 'password';
  // Reset the reveal toggle so it matches the (re)masked input.
  r.revealBtn.classList.remove('active');
  const revealLabel = t('btnReveal', 'Show');
  r.revealBtn.title = revealLabel;
  r.revealBtn.setAttribute('aria-label', revealLabel);
  r.tagsInput.value = entry ? formatTags(entry.tags) : '';
  r.cipherSelect.value = entry ? (entry.cipher || 'none') : 'none';
}

// ---- Tags <-> string -------------------------------------------------------

/**
 * "trabajo, banco personal" -> ['trabajo', 'banco personal'] (comma-separated,
 * trimmed, deduped case-insensitively; the vault layer re-normalizes anyway).
 * @param {string} str
 * @returns {string[]}
 */
export function parseTags(str) {
  if (typeof str !== 'string') return [];
  const seen = new Set();
  const out = [];
  for (const part of str.split(',')) {
    const tag = part.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

export function formatTags(tags) {
  return Array.isArray(tags) ? tags.join(', ') : '';
}

// ---- Password generator ------------------------------------------------------

const GEN_LOWER = 'abcdefghijklmnopqrstuvwxyz';
const GEN_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GEN_DIGITS = '0123456789';
const GEN_SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?';

/**
 * Unbiased random integer in [0, max) via rejection sampling.
 * @param {number} max
 * @returns {number}
 */
function randomBelow(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  let x;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return x % max;
}

/**
 * Generate a random password locally (never leaves the popup).
 * Guarantees at least one character of every enabled class.
 * @param {{length?: number, symbols?: boolean}} [opts]
 * @returns {string}
 */
export function generatePassword(opts = {}) {
  const length = Math.min(64, Math.max(8, opts.length || 20));
  const useSymbols = opts.symbols !== false;
  const classes = [GEN_LOWER, GEN_UPPER, GEN_DIGITS];
  if (useSymbols) classes.push(GEN_SYMBOLS);
  const all = classes.join('');

  // One char from each class first (guaranteed coverage)...
  const chars = classes.map((cls) => cls[randomBelow(cls.length)]);
  // ...then fill the rest from the full alphabet...
  while (chars.length < length) {
    chars.push(all[randomBelow(all.length)]);
  }
  // ...and shuffle (Fisher-Yates) so the guaranteed chars aren't positional.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/**
 * Wire the reveal toggle + generate button once at startup.
 * @param {{onGenerate?: () => void}} [hooks]
 */
export function initEntryForm(hooks = {}) {
  const r = refs();

  r.typeButtons.forEach((btn) => {
    btn.addEventListener('click', () => setFormType(btn.dataset.type));
  });

  r.revealBtn.addEventListener('click', () => {
    const hidden = r.secretInput.type === 'password';
    r.secretInput.type = hidden ? 'text' : 'password';
    const label = hidden ? t('btnHide', 'Hide') : t('btnReveal', 'Show');
    r.revealBtn.title = label;
    r.revealBtn.setAttribute('aria-label', label);
    r.revealBtn.classList.toggle('active', hidden);
  });

  r.generateBtn.addEventListener('click', () => {
    r.secretInput.value = generatePassword();
    r.secretInput.type = 'text';
    r.revealBtn.classList.add('active');
    if (hooks.onGenerate) hooks.onGenerate();
  });
}
