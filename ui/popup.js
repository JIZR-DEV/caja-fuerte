// ===================================
// CAJA FUERTE - Popup Logic (ES module)
// Single source of truth for all UI behavior:
// unlock/lock, list render, search, add/edit modal,
// context menu, keyboard shortcuts, clipboard, toasts,
// onboarding, encrypted share/import, decoy password.
//
// All vault mutations go through the service worker using the
// Section 5 message protocol. Display ciphers are cosmetic only.
// ===================================

import { applyCipher } from '../vault/funCiphers.js';
import { t, applyI18n } from './i18n.js';
import { needsOnboarding, startOnboarding } from './onboarding.js';
import { openShareDialog, openImportDialog } from './shareui.js';
import {
  initEntryForm,
  setFormType,
  setTypeSelectorDisabled,
  setContentFieldsDisabled,
  getFormType,
  readForm,
  fillForm
} from './entryform.js';
import { attachStrengthMeter } from './strength.js';

// ===================================
// State (single source of truth)
// ===================================

let isUnlocked = false;
let vaultData = [];          // canonical list of entries (full records or locked stubs)
let filteredLinks = [];      // current view (search/type/tag-filtered)
let selectedLinkId = null;   // numeric id of selected entry
let contextMenuLinkId = null;// numeric id targeted by the context menu
let editingLinkId = null;    // numeric id when the modal is in edit mode (null = add mode)
let editingLockedEntry = false; // modal is editing a time-locked stub (policy fields only)
let clipboardTimer = null;   // 30s clipboard auto-clear timer
let clipboardDirty = false;  // we put something on the clipboard that still needs clearing
let activeTypeFilter = '';   // '' = all | 'link' | 'note' | 'password'
let activeTag = null;        // selected tag chip (single-select) or null

// Thin wrapper over chrome.runtime.sendMessage that absorbs the error cases
// (service worker restarting, lastError) into a single `undefined` response so
// every callback can use the same `!response` guard without console noise.
function sendMessage(message, callback) {
  const cb = typeof callback === 'function' ? callback : () => {};
  try {
    chrome.runtime.sendMessage(message, (response) => {
      cb(chrome.runtime.lastError ? undefined : response);
    });
  } catch {
    cb(undefined);
  }
}

function entryType(entry) {
  return entry && (entry.type === 'note' || entry.type === 'password') ? entry.type : 'link';
}

const CIPHERS = ['none', 'caesar', 'morse', 'binary', 'atbash'];

// Short TEXT tokens (no emoji, no padlock for "none") shown in the badge.
const CIPHER_TOKENS = {
  caesar: 'CES',
  morse: 'MOR',
  binary: 'BIN',
  atbash: 'ATB',
  none: '—' // em dash
};

function cipherKey(cipher) {
  switch (cipher) {
    case 'morse': return 'cipherMorse';
    case 'binary': return 'cipherBinary';
    case 'caesar': return 'cipherCaesar';
    case 'atbash': return 'cipherAtbash';
    default: return 'cipherNone';
  }
}

function cipherName(cipher) {
  return t(cipherKey(cipher), { morse: 'Morse', binary: 'Binary', caesar: 'Caesar', atbash: 'Atbash', none: 'None' }[cipher] || 'None');
}

// ===================================
// DOM Elements
// ===================================

const lockedScreen = document.getElementById('locked-screen');
const unlockedScreen = document.getElementById('unlocked-screen');
const unlockForm = document.getElementById('unlock-form');
const passwordInput = document.getElementById('password-input');
const unlockError = document.getElementById('unlock-error');
const lockBtn = document.getElementById('lock-btn');
const menuBtn = document.getElementById('menu-btn');
const headerMenu = document.getElementById('header-menu');
const addpageBtn = document.getElementById('addpage-btn');
const expandBtn = document.getElementById('expand-btn');
const searchInput = document.getElementById('search-input');
const clearSearchBtn = document.getElementById('clear-search-btn');
const typeFilters = document.getElementById('type-filters');
const tagFilters = document.getElementById('tag-filters');
const linkList = document.getElementById('link-list');
const emptyState = document.getElementById('empty-state');
const addBtn = document.getElementById('add-btn');
const addFormModal = document.getElementById('add-form-modal');
const modalTitle = addFormModal.querySelector('.modal-header h2');
const closeFormBtn = document.getElementById('close-form-btn');
const cancelFormBtn = document.getElementById('cancel-form-btn');
const addLinkForm = document.getElementById('add-link-form');
const linkUrlInput = document.getElementById('link-url');
const linkUrlError = document.getElementById('link-url-error');
const linkTitleInput = document.getElementById('link-title');
const cipherSelect = document.getElementById('cipher-select');
const linkExpiryInput = document.getElementById('link-expiry');
const linkMaxOpensInput = document.getElementById('link-maxopens');
const linkUnlockAtInput = document.getElementById('link-unlockat');
const contextMenu = document.getElementById('context-menu');
const toastContainer = document.getElementById('toast-container');

// Decoy dialog
const decoyModal = document.getElementById('decoy-modal');
const decoyForm = document.getElementById('decoy-form');
const decoyCloseBtn = document.getElementById('decoy-close-btn');
const decoyCancelBtn = document.getElementById('decoy-cancel-btn');
const decoyCurrentInput = document.getElementById('decoy-current');
const decoyNewInput = document.getElementById('decoy-new');
const decoyConfirmInput = document.getElementById('decoy-confirm');
const decoyError = document.getElementById('decoy-error');
const decoyLinksContainer = document.getElementById('decoy-links');
const decoyAddLinkBtn = document.getElementById('decoy-add-link');

// Help dialog
const helpModal = document.getElementById('help-modal');
const helpCloseBtn = document.getElementById('help-close-btn');

// Support / donate dialog
const donateModal = document.getElementById('donate-modal');
const donateCloseBtn = document.getElementById('donate-close-btn');
const donateKofiBtn = document.getElementById('donate-kofi');
const donatePaypalBtn = document.getElementById('donate-paypal');

// External support links. Plain link-outs: no in-extension payment processing,
// no host permission and no network request from the extension itself.
const DONATE_KOFI_URL = 'https://ko-fi.com/jizr_dev';
const DONATE_PAYPAL_URL = 'https://www.paypal.com/paypalme/JIZRxxx';

// Encrypted backup dialogs (export / import)
const exportModal = document.getElementById('export-modal');
const exportForm = document.getElementById('export-form');
const exportPass = document.getElementById('export-pass');
const exportPass2 = document.getElementById('export-pass2');
const exportError = document.getElementById('export-error');
const exportCloseBtn = document.getElementById('export-close-btn');
const exportCancelBtn = document.getElementById('export-cancel-btn');
const importBackupModal = document.getElementById('import-backup-modal');
const importBackupForm = document.getElementById('import-backup-form');
const importFile = document.getElementById('import-file');
const importPass = document.getElementById('import-pass');
const importBackupError = document.getElementById('import-backup-error');
const importBackupCloseBtn = document.getElementById('import-backup-close-btn');
const importBackupCancelBtn = document.getElementById('import-backup-cancel-btn');

// ===================================
// Initialize
// ===================================

document.addEventListener('DOMContentLoaded', init);

// Opened as a full browser tab (?view=tab) rather than the small action popup?
const IS_TAB_VIEW = new URLSearchParams(location.search).get('view') === 'tab';

function init() {
  if (IS_TAB_VIEW) {
    document.body.classList.add('tab-view');
    // The expand button is pointless once we're already a full tab.
    if (expandBtn) expandBtn.style.display = 'none';
  }
  initTheme();
  applyI18n();
  setupEventListeners();
  loadVaultState();
}

// ===================================
// Theme (auto / light / dark)
// ===================================
// The preference is a non-sensitive UI setting stored in chrome.storage.local.
// MV3's CSP forbids inline scripts, so the attribute is set here at startup
// (a brief flash of the default dark theme on a light-themed OS is accepted).

const THEME_KEY = 'themePref';
const THEMES = ['auto', 'light', 'dark'];
let themePref = 'auto';

function applyTheme(pref) {
  themePref = THEMES.includes(pref) ? pref : 'auto';
  if (themePref === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', themePref);
  }
  updateThemeMenuLabel();
}

function themeLabel() {
  const names = {
    auto: t('themeAuto', 'Theme: auto'),
    light: t('themeLight', 'Theme: light'),
    dark: t('themeDark', 'Theme: dark')
  };
  return names[themePref] || names.auto;
}

function updateThemeMenuLabel() {
  const label = document.getElementById('theme-menu-label');
  if (label) label.textContent = themeLabel();
}

function initTheme() {
  try {
    chrome.storage.local.get(THEME_KEY, (result) => {
      applyTheme(result && result[THEME_KEY]);
    });
  } catch {
    applyTheme('auto');
  }
}

function cycleTheme() {
  const next = THEMES[(THEMES.indexOf(themePref) + 1) % THEMES.length];
  applyTheme(next);
  try {
    chrome.storage.local.set({ [THEME_KEY]: next });
  } catch {
    // Preference simply won't persist.
  }
  showToast(themeLabel(), 'info');
}

function setupEventListeners() {
  // Unlock / lock
  unlockForm.addEventListener('submit', handleUnlock);
  lockBtn.addEventListener('click', lockVault);

  // Header overflow menu
  menuBtn.addEventListener('click', toggleHeaderMenu);
  headerMenu.addEventListener('click', handleHeaderMenuClick);

  // Add the current page / open in a full tab
  addpageBtn.addEventListener('click', addCurrentPage);
  expandBtn.addEventListener('click', openInTab);

  // Search
  searchInput.addEventListener('input', handleSearch);
  clearSearchBtn.addEventListener('click', clearSearch);

  // Type / tag filter chips
  typeFilters.addEventListener('click', handleTypeFilterClick);
  tagFilters.addEventListener('click', handleTagFilterClick);

  // Add / edit modal
  addBtn.addEventListener('click', () => openLinkForm());
  closeFormBtn.addEventListener('click', closeModal);
  cancelFormBtn.addEventListener('click', closeModal);
  addLinkForm.addEventListener('submit', handleSaveLink);
  linkUrlInput.addEventListener('input', clearUrlError);
  addFormModal.addEventListener('click', (e) => {
    if (e.target === addFormModal) closeModal();
  });
  initEntryForm();

  // Decoy dialog
  decoyAddLinkBtn.addEventListener('click', () => addDecoyRow());
  decoyCloseBtn.addEventListener('click', closeDecoyModal);
  decoyCancelBtn.addEventListener('click', closeDecoyModal);
  decoyForm.addEventListener('submit', handleSetDecoy);
  decoyModal.addEventListener('click', (e) => {
    if (e.target === decoyModal) closeDecoyModal();
  });

  // Help dialog
  helpCloseBtn.addEventListener('click', () => helpModal.classList.add('hidden'));
  helpModal.addEventListener('click', (e) => {
    if (e.target === helpModal) helpModal.classList.add('hidden');
  });

  // Support / donate dialog
  donateCloseBtn.addEventListener('click', closeDonateModal);
  donateModal.addEventListener('click', (e) => {
    if (e.target === donateModal) closeDonateModal();
  });
  donateKofiBtn.addEventListener('click', () => { openExternal(DONATE_KOFI_URL); closeDonateModal(); });
  donatePaypalBtn.addEventListener('click', () => { openExternal(DONATE_PAYPAL_URL); closeDonateModal(); });

  // Encrypted backup dialogs
  exportForm.addEventListener('submit', handleExportBackup);
  exportCloseBtn.addEventListener('click', closeExportModal);
  exportCancelBtn.addEventListener('click', closeExportModal);
  exportModal.addEventListener('click', (e) => { if (e.target === exportModal) closeExportModal(); });
  importBackupForm.addEventListener('submit', handleImportBackup);
  importBackupCloseBtn.addEventListener('click', closeImportBackupModal);
  importBackupCancelBtn.addEventListener('click', closeImportBackupModal);
  importBackupModal.addEventListener('click', (e) => { if (e.target === importBackupModal) closeImportBackupModal(); });

  // Link list interactions (each registered exactly once)
  linkList.addEventListener('click', handleLinkClick);
  linkList.addEventListener('dblclick', handleLinkDoubleClick);
  linkList.addEventListener('auxclick', handleMiddleClick);
  linkList.addEventListener('contextmenu', handleLinkContextMenu);
  linkList.addEventListener('keydown', handleRowKeyDown);

  // Context menu: one delegated handler on the menu itself
  contextMenu.addEventListener('click', handleContextMenuClick);
  // Close context menu / header menu on any outside click
  document.addEventListener('click', handleDocumentClick);

  // Single keyboard handler
  document.addEventListener('keydown', handleKeyDown);

  // Clipboard hygiene: clear on unload
  window.addEventListener('beforeunload', clearClipboard);
}

// ===================================
// Vault State Bootstrap
// ===================================

function loadVaultState() {
  sendMessage({ action: 'getState' }, (response) => {
    if (!response || !response.success) {
      showLockedScreen();
      return;
    }
    if (!response.setupComplete) {
      // First run: hand off to the onboarding flow (owned by onboarding.js).
      runOnboarding();
      return;
    }
    if (typeof response.autoLockTimeout === 'number' && response.autoLockTimeout > 0) {
      autoLockTimeoutMs = response.autoLockTimeout;
    }
    if (response.isUnlocked) {
      isUnlocked = true;
      vaultData = normalizeLinks(response.links);
      showUnlockedScreen();
    } else {
      showLockedScreen();
    }
  });
}

// --- Inactivity auto-lock (popup-driven) ---
// MV3 service workers are torn down while idle, so a worker-side setTimeout
// cannot be relied on to enforce the inactivity timeout. While the popup is
// open we enforce it here; once the popup closes, the memory-only session key
// is discarded by the worker anyway, so the vault locks either way.
let autoLockTimeoutMs = 5 * 60 * 1000;
let lastActivityAt = Date.now();
let idleCheckTimer = null;
const IDLE_ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'];

function markActivity() { lastActivityAt = Date.now(); }

function startIdleWatcher() {
  stopIdleWatcher();
  lastActivityAt = Date.now();
  IDLE_ACTIVITY_EVENTS.forEach(ev => document.addEventListener(ev, markActivity, true));
  const cadence = Math.min(30000, Math.max(1000, Math.floor(autoLockTimeoutMs / 4)));
  idleCheckTimer = setInterval(() => {
    if (!isUnlocked) { stopIdleWatcher(); return; }
    if (Date.now() - lastActivityAt >= autoLockTimeoutMs) {
      lockVault();
    }
  }, cadence);
}

function stopIdleWatcher() {
  if (idleCheckTimer) { clearInterval(idleCheckTimer); idleCheckTimer = null; }
  IDLE_ACTIVITY_EVENTS.forEach(ev => document.removeEventListener(ev, markActivity, true));
}

function reloadState() {
  loadVaultState();
}

function runOnboarding() {
  if (typeof startOnboarding === 'function') {
    startOnboarding({ onComplete: reloadState });
  } else {
    showLockedScreen();
  }
}

function normalizeLinks(links) {
  return (links || []).map(l => ({ ...l, id: Number(l.id) }));
}

function showLockedScreen() {
  isUnlocked = false;
  stopIdleWatcher();
  lockedScreen.classList.remove('hidden');
  unlockedScreen.classList.add('hidden');
  passwordInput.value = '';
  unlockError.textContent = '';
  passwordInput.focus();
}

function showUnlockedScreen() {
  isUnlocked = true;
  lockedScreen.classList.add('hidden');
  unlockedScreen.classList.remove('hidden');
  selectedLinkId = null;
  activeTypeFilter = '';
  activeTag = null;
  syncTypeChips();
  applyFilterAndRender();
  startIdleWatcher();
}

// ===================================
// Unlock / Lock
// ===================================

function handleUnlock(e) {
  e.preventDefault();
  const password = passwordInput.value;

  if (!password) {
    unlockError.textContent = t('errEnterPassword', 'Please enter a password');
    return;
  }

  sendMessage({ action: 'unlock', password }, (response) => {
    if (response && response.success) {
      vaultData = normalizeLinks(response.links);
      showUnlockedScreen();
      showToast(t('toastUnlocked', 'Vault unlocked'), 'success');
    } else {
      const raw = (response && response.error) || '';
      unlockError.textContent = /incorrect password/i.test(raw)
        ? t('errIncorrectPassword', 'Incorrect password')
        : (raw || t('errIncorrectPassword', 'Incorrect password'));
      passwordInput.value = '';
      passwordInput.focus();
    }
  });
}

function lockVault() {
  sendMessage({ action: 'lock' }, () => {
    vaultData = [];
    filteredLinks = [];
    selectedLinkId = null;
    contextMenuLinkId = null;
    hideContextMenu();
    closeHeaderMenu();
    closeModal();
    showLockedScreen();
    showToast(t('toastLocked', 'Vault locked'), 'info');
  });
}

// ===================================
// Header Overflow Menu
// ===================================

function toggleHeaderMenu(e) {
  e.stopPropagation();
  const open = headerMenu.classList.toggle('hidden');
  menuBtn.setAttribute('aria-expanded', String(!open));
}

function closeHeaderMenu() {
  headerMenu.classList.add('hidden');
  menuBtn.setAttribute('aria-expanded', 'false');
}

function handleHeaderMenuClick(e) {
  const item = e.target.closest('.dropdown-item');
  if (!item) return;
  const which = item.dataset.menu;
  closeHeaderMenu();
  if (which === 'import') {
    openImportDialog({
      onAdded: () => {
        refreshLinks();
        showToast(t('toastImported', 'Link added to your vault'), 'success');
      }
    });
  } else if (which === 'export') {
    openExportModal();
  } else if (which === 'import-backup') {
    openImportBackupModal();
  } else if (which === 'decoy') {
    openDecoyModal();
  } else if (which === 'theme') {
    cycleTheme();
  } else if (which === 'help') {
    helpModal.classList.remove('hidden');
  } else if (which === 'donate') {
    openDonateModal();
  }
}

// ===================================
// Encrypted backup (export / import)
// ===================================

function openExportModal() {
  exportForm.reset();
  exportError.classList.add('hidden');
  exportModal.classList.remove('hidden');
  exportPass.focus();
}

function closeExportModal() {
  exportModal.classList.add('hidden');
}

function openImportBackupModal() {
  importBackupForm.reset();
  importBackupError.classList.add('hidden');
  importBackupModal.classList.remove('hidden');
  importFile.focus();
}

function closeImportBackupModal() {
  importBackupModal.classList.add('hidden');
}

function backupFilename() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `caja-fuerte-backup-${stamp}.cfb`;
}

function downloadTextFile(text, filename) {
  const blob = new Blob([text], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  if (a.parentNode) a.parentNode.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function handleExportBackup(e) {
  e.preventDefault();
  exportError.classList.add('hidden');
  const p1 = exportPass.value;
  const p2 = exportPass2.value;
  if (!p1) return;
  if (p1 !== p2) {
    exportError.textContent = t('backupMismatch', 'Passphrases do not match');
    exportError.classList.remove('hidden');
    return;
  }
  sendMessage({ action: 'exportVault', passphrase: p1 }, (response) => {
    if (response && response.success && response.backup) {
      downloadTextFile(response.backup, backupFilename());
      closeExportModal();
      showToast(t('toastExported', 'Backup downloaded'), 'success');
    } else {
      exportError.textContent = (response && response.error) || t('backupError', 'Could not create backup');
      exportError.classList.remove('hidden');
    }
  });
}

function handleImportBackup(e) {
  e.preventDefault();
  importBackupError.classList.add('hidden');
  const file = importFile.files && importFile.files[0];
  const pass = importPass.value;
  if (!file || !pass) return;
  file.text().then((text) => {
    sendMessage({ action: 'importVault', text, passphrase: pass }, (response) => {
      if (response && response.success) {
        closeImportBackupModal();
        showToast(t('toastRestored', 'Restored {n} links').replace('{n}', String(response.imported || 0)), 'success');
        refreshLinks();
      } else {
        importBackupError.textContent = (response && response.error) || t('backupError', 'Incorrect passphrase or invalid backup file');
        importBackupError.classList.remove('hidden');
      }
    });
  }).catch(() => {
    importBackupError.textContent = t('backupError', 'Incorrect passphrase or invalid backup file');
    importBackupError.classList.remove('hidden');
  });
}

function openDonateModal() {
  donateModal.classList.remove('hidden');
}

function closeDonateModal() {
  donateModal.classList.add('hidden');
}

// Open an external page (donation links) in a real browser tab, with a
// window.open fallback. The extension makes no network request itself.
function openExternal(url) {
  if (chrome.tabs && chrome.tabs.create) {
    chrome.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener');
  }
}

// ===================================
// Search
// ===================================

function handleSearch() {
  applyFilterAndRender();
}

function clearSearch() {
  searchInput.value = '';
  clearSearchBtn.classList.add('hidden');
  applyFilterAndRender();
}

// ===================================
// Type & tag filters
// ===================================

function handleTypeFilterClick(e) {
  const chip = e.target.closest('.type-chip');
  if (!chip) return;
  activeTypeFilter = chip.dataset.type || '';
  syncTypeChips();
  applyFilterAndRender();
}

function syncTypeChips() {
  typeFilters.querySelectorAll('.type-chip').forEach((chip) => {
    const active = (chip.dataset.type || '') === activeTypeFilter;
    chip.classList.toggle('active', active);
    chip.setAttribute('aria-selected', String(active));
  });
}

function handleTagFilterClick(e) {
  const chip = e.target.closest('.tag-chip');
  if (!chip) return;
  const tag = chip.dataset.tag;
  activeTag = activeTag === tag ? null : tag;
  applyFilterAndRender();
}

// The tag row is derived from the DECRYPTED entries in memory (tags are
// encrypted at rest). Single-select toggle; hidden when no entry has tags.
function renderTagChips() {
  const tagSet = new Map(); // lowercase -> display form (first seen)
  for (const entry of vaultData) {
    for (const tag of entry.tags || []) {
      const key = tag.toLowerCase();
      if (!tagSet.has(key)) tagSet.set(key, tag);
    }
  }
  // Drop a stale active tag (e.g. last tagged entry deleted).
  if (activeTag && !tagSet.has(activeTag.toLowerCase())) activeTag = null;

  if (tagSet.size === 0) {
    tagFilters.classList.add('hidden');
    tagFilters.replaceChildren();
    return;
  }

  const frag = document.createDocumentFragment();
  for (const tag of [...tagSet.values()].sort((a, b) => a.localeCompare(b))) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tag-chip' + (activeTag === tag ? ' active' : '');
    chip.dataset.tag = tag;
    chip.textContent = '#' + tag;
    frag.appendChild(chip);
  }
  tagFilters.replaceChildren(frag);
  tagFilters.classList.remove('hidden');
}

// ===================================
// Render
// ===================================

function isLocked(link) {
  // A time-locked record arrives as a redacted stub (no url/title).
  return !!link.locked;
}

function renderLinkList() {
  if (filteredLinks.length === 0) {
    linkList.classList.add('hidden');
    emptyState.classList.remove('hidden');
    linkList.replaceChildren();
    return;
  }

  linkList.classList.remove('hidden');
  emptyState.classList.add('hidden');

  const frag = document.createDocumentFragment();
  for (const link of filteredLinks) {
    frag.appendChild(buildRow(link));
  }
  linkList.replaceChildren(frag);
}

// A stable color derived from the link's label, so each entry has a recognizable
// colored initial (no favicon fetch, no domain leak).
function avatarColor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
  return `hsl(${h}, 48%, 42%)`;
}

function buildAvatar(link, locked) {
  const av = document.createElement('div');
  av.className = 'link-avatar';
  if (locked) {
    av.classList.add('locked');
    av.textContent = '🔒';
    return av;
  }
  const type = entryType(link);
  const label = (link.title || '').trim() || (link.url || '');
  if (type === 'note') {
    av.classList.add('type-note');
    av.appendChild(noteSvg());
    av.style.background = avatarColor(label || 'x');
    return av;
  }
  if (type === 'password') {
    av.classList.add('type-password');
    av.appendChild(keySvg());
    av.style.background = avatarColor(label || 'x');
    return av;
  }
  let initial = '?';
  for (const ch of label) { if (ch.trim()) { initial = ch.toUpperCase(); break; } }
  av.textContent = initial;
  av.style.background = avatarColor(label || 'x');
  return av;
}

function noteSvg() {
  return svgEl([
    ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
    ['polyline', { points: '14 2 14 8 20 8' }],
    ['line', { x1: '8', y1: '13', x2: '16', y2: '13' }],
    ['line', { x1: '8', y1: '17', x2: '13', y2: '17' }]
  ]);
}

function keySvg() {
  return svgEl([
    ['path', { d: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m3 3L22 7l-3-3' }]
  ]);
}

// The masked placeholder shown instead of a password's secret. The secret is
// present in memory (the record is decrypted) but NEVER rendered in the list.
const SECRET_MASK = '••••••••';

function buildRow(link) {
  const locked = isLocked(link);
  const cipher = link.cipher || 'none';

  const item = document.createElement('div');
  item.className = 'link-item' + (link.id === selectedLinkId ? ' selected' : '') + (locked ? ' locked' : '');
  item.dataset.id = String(link.id);
  item.setAttribute('role', 'button');
  item.setAttribute('tabindex', '0');

  // Colored letter avatar (favicon-like, fully local — no network, privacy-safe).
  item.appendChild(buildAvatar(link, locked));

  const info = document.createElement('div');
  info.className = 'link-item-info';

  const titleEl = document.createElement('div');
  titleEl.className = 'link-item-title';

  const urlEl = document.createElement('div');
  urlEl.className = 'link-item-url';

  const type = entryType(link);

  if (locked) {
    const dateStr = formatDate(link.unlockAt);
    titleEl.textContent = t('badgeLocked', 'LOCKED');
    urlEl.textContent = t('lockedUntil', 'Locked until {date}').replace('{date}', dateStr);
    item.setAttribute('aria-label', t('lockedUntil', 'Locked until {date}').replace('{date}', dateStr));
  } else if (type === 'note') {
    titleEl.textContent = link.title || t('typeNote', 'Note');
    // First line of the note as the subtitle, truncated.
    const firstLine = (link.body || '').split('\n').find((l) => l.trim()) || '';
    urlEl.textContent = truncateUrl(firstLine, 48);
    item.setAttribute('aria-label', `${titleEl.textContent} — ${t('typeNote', 'Note')}`);
  } else if (type === 'password') {
    titleEl.textContent = link.title;
    // Username (if any) + mask; the secret itself is never rendered.
    urlEl.textContent = link.username ? `${link.username} · ${SECRET_MASK}` : SECRET_MASK;
    item.setAttribute('aria-label', `${link.title} — ${t('typePassword', 'Password')}`);
  } else {
    const displayUrl = applyCipher(link.url, cipher);
    titleEl.textContent = link.title;
    urlEl.textContent = truncateUrl(displayUrl);
    item.setAttribute('aria-label', `${link.title} — ${link.url}`);
  }

  info.append(titleEl, urlEl);
  item.appendChild(info);

  // Row action buttons (visible on hover/focus; always reachable by keyboard).
  if (!locked) {
    const actions = document.createElement('div');
    actions.className = 'link-actions';
    if (type === 'link') {
      actions.append(
        makeActionBtn('open', 'actOpen', 'Open', actionOpenSvg()),
        makeActionBtn('copy', 'actCopy', 'Copy', actionCopySvg()),
        makeActionBtn('share', 'actShare', 'Share', actionShareSvg())
      );
    } else if (type === 'password') {
      if (link.username) {
        actions.append(makeActionBtn('copy-user', 'ctxCopyUser', 'Copy username', actionUserSvg()));
      }
      actions.append(
        makeActionBtn('copy', 'ctxCopyPass', 'Copy password', actionCopySvg()),
        makeActionBtn('share', 'actShare', 'Share', actionShareSvg())
      );
    } else {
      actions.append(
        makeActionBtn('copy', 'ctxCopyNote', 'Copy note', actionCopySvg()),
        makeActionBtn('share', 'actShare', 'Share', actionShareSvg())
      );
    }
    item.appendChild(actions);
  } else {
    const badge = document.createElement('span');
    badge.className = 'locked-badge';
    badge.textContent = t('badgeLocked', 'LOCKED');
    item.appendChild(badge);
  }

  // Cipher badge (links only): short text token + aria-label.
  if (type === 'link') {
    const badge = document.createElement('span');
    badge.className = 'cipher-badge ' + cipher;
    const name = cipherName(cipher);
    badge.setAttribute('aria-label', t('cipherAria', 'Cipher: {name}').replace('{name}', name));
    badge.title = name;
    badge.textContent = CIPHER_TOKENS[cipher] || CIPHER_TOKENS.none;
    item.appendChild(badge);
  }

  return item;
}

function actionUserSvg() {
  return svgEl([
    ['path', { d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' }],
    ['circle', { cx: '12', cy: '7', r: '4' }]
  ]);
}

function makeActionBtn(act, key, fallback, svg) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'link-action-btn';
  btn.dataset.act = act;
  const label = t(key, fallback);
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.appendChild(svg);
  return btn;
}

function svgEl(paths) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const [tag, attrs] = d;
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.appendChild(node);
  }
  return svg;
}

function actionOpenSvg() {
  return svgEl([
    ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }],
    ['polyline', { points: '15 3 21 3 21 9' }],
    ['line', { x1: '10', y1: '14', x2: '21', y2: '3' }]
  ]);
}

function actionCopySvg() {
  return svgEl([
    ['rect', { x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' }],
    ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }]
  ]);
}

function actionShareSvg() {
  return svgEl([
    ['circle', { cx: '18', cy: '5', r: '3' }],
    ['circle', { cx: '6', cy: '12', r: '3' }],
    ['circle', { cx: '18', cy: '19', r: '3' }],
    ['line', { x1: '8.59', y1: '13.51', x2: '15.42', y2: '17.49' }],
    ['line', { x1: '15.41', y1: '6.51', x2: '8.59', y2: '10.49' }]
  ]);
}

function renderAndScrollToSelected() {
  renderLinkList();
  const selectedEl = linkList.querySelector(`.link-item[data-id="${selectedLinkId}"]`);
  if (selectedEl) {
    selectedEl.focus();
    selectedEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function truncateUrl(url, maxLength = 40) {
  if (url.length <= maxLength) return url;
  return url.substring(0, maxLength) + '...';
}

function formatDate(epoch) {
  if (!epoch) return '';
  try {
    return new Date(epoch).toLocaleDateString();
  } catch {
    return '';
  }
}

// ===================================
// Helpers
// ===================================

function getLinkById(id) {
  return vaultData.find(l => l.id === id);
}

function getLinkIdFromElement(el) {
  const item = el.closest('.link-item');
  return item ? Number(item.dataset.id) : null;
}

function getFilteredIndex(id) {
  return filteredLinks.findIndex(l => l.id === id);
}

// Re-apply the current search + type + tag filters and re-render (keeps the
// view in sync after mutations). A password's secret is never matched.
function applyFilterAndRender() {
  const query = searchInput.value.toLowerCase().trim();
  clearSearchBtn.classList.toggle('hidden', !query);

  filteredLinks = vaultData.filter((entry) => {
    if (activeTypeFilter && entryType(entry) !== activeTypeFilter) return false;
    if (activeTag) {
      if (isLocked(entry)) return false;
      const wanted = activeTag.toLowerCase();
      if (!(entry.tags || []).some((tg) => tg.toLowerCase() === wanted)) return false;
    }
    if (!query) return true;
    if (isLocked(entry)) return false;
    const haystacks = [
      entry.title || '',
      entry.url || '',
      (entry.tags || []).join(' '),
      entry.username || '',
      entryType(entry) === 'note' ? (entry.body || '') : ''
    ];
    return haystacks.some((h) => h.toLowerCase().includes(query));
  });

  renderTagChips();
  renderLinkList();
}

// ===================================
// Row Interactions
// ===================================

function handleLinkClick(e) {
  // Row action buttons take priority over row selection.
  const actBtn = e.target.closest('.link-action-btn');
  if (actBtn) {
    e.stopPropagation();
    const id = getLinkIdFromElement(actBtn);
    const link = getLinkById(id);
    if (!link || isLocked(link)) return;
    const act = actBtn.dataset.act;
    if (act === 'open') openLink(link);
    else if (act === 'copy') copyMain(link);
    else if (act === 'copy-user') copyUsername(link);
    else if (act === 'share') shareLink(link);
    return;
  }

  const id = getLinkIdFromElement(e.target);
  if (id == null) return;

  const link = getLinkById(id);
  // Ctrl/Cmd + click copies the entry's main content (url/secret/note)
  if ((e.ctrlKey || e.metaKey) && link && !isLocked(link)) {
    e.preventDefault();
    copyMain(link);
    return;
  }

  selectedLinkId = id;
  renderLinkList();
}

// Double-click = the entry's primary action: open a link, copy a note/secret.
function primaryAction(link) {
  if (entryType(link) === 'link') openLink(link);
  else copyMain(link);
}

function handleLinkDoubleClick(e) {
  if (e.target.closest('.link-action-btn')) return;
  const id = getLinkIdFromElement(e.target);
  if (id == null) return;
  const link = getLinkById(id);
  if (link && !isLocked(link)) primaryAction(link);
}

function handleMiddleClick(e) {
  if (e.button !== 1) return;
  const id = getLinkIdFromElement(e.target);
  if (id == null) return;
  e.preventDefault();
  const link = getLinkById(id);
  if (link && !isLocked(link)) {
    if (entryType(link) === 'link') openLink(link, true);
    else copyMain(link);
  }
}

function handleLinkContextMenu(e) {
  const id = getLinkIdFromElement(e.target);
  if (id == null) return;
  e.preventDefault();
  selectedLinkId = id;
  renderLinkList();
  showContextMenu(e, id);
}

// Rows are real controls: Enter/Space open, c copies, Del deletes.
function handleRowKeyDown(e) {
  const item = e.target.closest('.link-item');
  if (!item) return;
  const id = Number(item.dataset.id);
  const link = getLinkById(id);
  if (!link) return;

  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    selectedLinkId = id;
    if (!isLocked(link)) primaryAction(link);
    else renderLinkList();
  }
}

// ===================================
// Context Menu
// ===================================

function showContextMenu(e, id) {
  contextMenuLinkId = id;
  const link = getLinkById(id);
  if (!link) return;

  const locked = isLocked(link);
  const type = entryType(link);

  // Disable non-applicable actions: everything but edit/delete for locked
  // rows; open/cipher only exist for links; copy-user only for passwords
  // that have a username.
  contextMenu.querySelectorAll('.context-item').forEach((btn) => {
    const action = btn.dataset.action;
    let disable = locked && action !== 'delete' && action !== 'edit';
    if (!locked) {
      if ((action === 'open' || action === 'toggle-cipher') && type !== 'link') disable = true;
      if (action === 'copy-user' && !(type === 'password' && link.username)) disable = true;
    } else if (action === 'copy-user') {
      disable = true;
    }
    btn.disabled = disable;
    btn.classList.toggle('disabled', disable);
    // Hide rather than gray out the actions that can never apply to this type.
    const hide = !locked && (
      ((action === 'open' || action === 'toggle-cipher') && type !== 'link') ||
      (action === 'copy-user' && type !== 'password')
    );
    btn.classList.toggle('hidden', hide);
  });

  // Per-type label for the main copy action.
  const copyItem = contextMenu.querySelector('[data-action="copy"] .context-item-text');
  if (copyItem) {
    copyItem.textContent = type === 'password'
      ? t('ctxCopyPass', 'Copy password')
      : type === 'note'
        ? t('ctxCopyNote', 'Copy note')
        : t('ctxCopy', 'Copy URL');
  }

  // Update toggle-cipher label
  const toggleItem = contextMenu.querySelector('[data-action="toggle-cipher"]');
  if (toggleItem) {
    const textSpan = toggleItem.querySelector('.context-item-text');
    if (textSpan) textSpan.textContent = t('ctxToggleCipher', 'Toggle cipher');
  }

  const menuWidth = 200;
  const menuHeight = 300;
  // The menu is position:fixed, so viewport coordinates (clientX/Y) are the
  // right frame of reference; pageX/Y drifts once the tab view scrolls.
  let left = e.clientX;
  let top = e.clientY;

  if (left + menuWidth > window.innerWidth) left = window.innerWidth - menuWidth - 10;
  if (top + menuHeight > window.innerHeight) top = window.innerHeight - menuHeight - 10;
  left = Math.max(10, left);
  top = Math.max(10, top);

  contextMenu.style.left = `${left}px`;
  contextMenu.style.top = `${top}px`;
  contextMenu.classList.remove('hidden');
}

function hideContextMenu() {
  contextMenu.classList.add('hidden');
  contextMenuLinkId = null;
}

function handleDocumentClick(e) {
  if (!contextMenu.classList.contains('hidden') && !contextMenu.contains(e.target)) {
    hideContextMenu();
  }
  if (!headerMenu.classList.contains('hidden') && !headerMenu.contains(e.target) && e.target !== menuBtn && !menuBtn.contains(e.target)) {
    closeHeaderMenu();
  }
}

function handleContextMenuClick(e) {
  const item = e.target.closest('.context-item');
  if (!item || item.disabled) return;

  const action = item.dataset.action;
  const link = getLinkById(contextMenuLinkId);
  hideContextMenu();
  if (!link) return;

  switch (action) {
    case 'copy':
      if (!isLocked(link)) copyMain(link);
      break;
    case 'copy-user':
      if (!isLocked(link)) copyUsername(link);
      break;
    case 'open':
      if (!isLocked(link)) openLink(link);
      break;
    case 'edit':
      openLinkForm(link);
      break;
    case 'share':
      if (!isLocked(link)) shareLink(link);
      break;
    case 'toggle-cipher':
      if (!isLocked(link)) toggleCipher(link);
      break;
    case 'delete':
      confirmDeleteLink(link);
      break;
  }
}

// ===================================
// Add / Edit Modal
// ===================================

function dateToInput(epoch) {
  if (!epoch) return '';
  try {
    const d = new Date(epoch);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return '';
  }
}

function inputToEpoch(value) {
  if (!value) return null;
  const ms = new Date(value + 'T00:00:00').getTime();
  return Number.isFinite(ms) ? ms : null;
}

// "Expires on <day>" means the entry is still valid THROUGH that day, so the
// expiry timestamp is the end of the selected day (unlockAt stays start-of-day:
// "locked until <day>" naturally unlocks when that day begins).
function inputToEpochEndOfDay(value) {
  if (!value) return null;
  const ms = new Date(value + 'T23:59:59.999').getTime();
  return Number.isFinite(ms) ? ms : null;
}

function openLinkForm(link = null) {
  editingLinkId = link ? link.id : null;
  editingLockedEntry = !!(link && isLocked(link));
  modalTitle.textContent = link
    ? t('modalEditTitle', 'Edit entry')
    : t('modalAddTitle', 'New entry');

  // fillForm also sets the type-specific field visibility (setFormType).
  fillForm(link && !editingLockedEntry ? link : null);
  // An entry's type is immutable once created.
  setTypeSelectorDisabled(!!link);
  if (editingLockedEntry) {
    // Locked stub being edited: its content is unavailable (and must never be
    // overwritten with the empty form), so only the policy fields are editable.
    setFormType(entryType(link));
  }
  setContentFieldsDisabled(editingLockedEntry);
  linkExpiryInput.value = link ? dateToInput(link.expiresAt) : '';
  linkMaxOpensInput.value = link && link.maxOpens != null ? String(link.maxOpens) : '';
  linkUnlockAtInput.value = link ? dateToInput(link.unlockAt) : '';

  clearUrlError();
  addFormModal.classList.remove('hidden');
  if (editingLockedEntry) {
    showToast(t('editLockedHint', 'Time-locked entry: only dates and limits can be edited'), 'info');
    linkUnlockAtInput.focus();
  } else if (getFormType() === 'note') {
    linkTitleInput.focus();
  } else {
    linkUrlInput.focus();
  }
}

function closeModal() {
  addFormModal.classList.add('hidden');
  editingLinkId = null;
  editingLockedEntry = false;
  setContentFieldsDisabled(false);
  clearUrlError();
}

function clearUrlError() {
  linkUrlInput.classList.remove('input-error');
  linkUrlError.textContent = '';
  linkUrlError.classList.add('hidden');
}

function showUrlError(msg) {
  linkUrlInput.classList.add('input-error');
  linkUrlError.textContent = msg;
  linkUrlError.classList.remove('hidden');
}

// Open this UI in a full browser tab so it can use the whole window height
// (a toolbar popup is capped at ~600px tall).
function openInTab() {
  const url = chrome.runtime.getURL('ui/popup.html?view=tab');
  if (chrome.tabs && chrome.tabs.create) {
    chrome.tabs.create({ url });
    if (!IS_TAB_VIEW && window.close) window.close();
  } else {
    window.open(url, '_blank');
  }
}

// Grab the active tab's URL + title (granted by the "activeTab" permission when
// the user invokes the extension) and prefill the add form. Works in Chrome and
// Firefox. Skips internal/extension pages.
function addCurrentPage() {
  if (!chrome.tabs || !chrome.tabs.query) {
    openLinkForm();
    return;
  }
  const handle = (tabs) => {
    const tab = (tabs && tabs[0]) || null;
    const url = tab && tab.url ? tab.url : '';
    const isWeb = /^https?:\/\//i.test(url);
    if (!isWeb) {
      showToast(t('noPageToAdd', 'Open a web page first'), 'info');
      openLinkForm();
      return;
    }
    let title = (tab.title || '').trim();
    if (!title) {
      try { title = new URL(url).hostname; } catch { title = url; }
    }
    openAddFormPrefilled(url, title);
  };
  try {
    const q = IS_TAB_VIEW ? { active: true, lastFocusedWindow: true } : { active: true, currentWindow: true };
    chrome.tabs.query(q, handle);
  } catch {
    openLinkForm();
  }
}

// Open the add form (NOT edit mode) and prefill URL + title.
function openAddFormPrefilled(url, title) {
  openLinkForm();
  linkUrlInput.value = url;
  linkTitleInput.value = title;
  clearUrlError();
  linkTitleInput.focus();
}

function collectExtraFields() {
  const maxOpensRaw = linkMaxOpensInput.value.trim();
  const maxOpens = maxOpensRaw ? Math.max(1, parseInt(maxOpensRaw, 10)) : null;
  return {
    expiresAt: inputToEpochEndOfDay(linkExpiryInput.value),
    maxOpens: Number.isFinite(maxOpens) ? maxOpens : null,
    unlockAt: inputToEpoch(linkUnlockAtInput.value)
  };
}

function handleSaveLink(e) {
  e.preventDefault();

  const extra = collectExtraFields();
  // A past expiry would silently hard-delete the entry on the next refresh.
  if (extra.expiresAt != null && extra.expiresAt <= Date.now()) {
    showToast(t('errExpiryPast', 'The expiry date must be in the future'), 'error');
    return;
  }

  // Time-locked stub: the content fields are empty/disabled, so sending them
  // would wipe the stored content. Only the policy fields may change.
  if (editingLinkId != null && editingLockedEntry) {
    saveEntryUpdates(editingLinkId, extra);
    return;
  }

  const data = readForm();

  // Per-type client-side validation (the vault re-validates server-side).
  if (data.type === 'link') {
    if (!data.url || !data.title) {
      showToast(t('toastFieldsRequired', 'Please complete all fields'), 'error');
      return;
    }
    if (!isHttpUrl(data.url)) {
      showUrlError(t('toastUrlInvalid', 'Invalid URL'));
      return;
    }
  } else if (data.type === 'note') {
    if (!data.title && !data.body.trim()) {
      showToast(t('errNoteEmpty', 'A note needs a title or content'), 'error');
      return;
    }
  } else if (data.type === 'password') {
    if (!data.title || !data.body) {
      showToast(t('errSecretRequired', 'Name and password are required'), 'error');
      return;
    }
    if (data.url && !isHttpUrl(data.url)) {
      showUrlError(t('toastUrlInvalid', 'Invalid URL'));
      return;
    }
  }

  const entry = { ...data, ...extra };

  if (editingLinkId != null) {
    // Type is immutable: don't send it on update.
    const { type: _omit, ...updates } = entry;
    saveEntryUpdates(editingLinkId, updates);
  } else {
    sendMessage(
      { action: 'addEntry', entry },
      (response) => {
        const rec = response && (response.entry || response.link);
        if (response && response.success && rec) {
          const record = { ...rec, id: Number(rec.id) };
          vaultData.push(record);
          applyFilterAndRender();
          closeModal();
          showToast(t('toastAdded', 'Entry added'), 'success');
        } else {
          showToast((response && response.error) || t('errActionFailed', 'The action could not be completed'), 'error');
        }
      }
    );
  }
}

function saveEntryUpdates(id, updates) {
  sendMessage(
    { action: 'updateEntry', id, updates },
    (response) => {
      const rec = response && (response.entry || response.link);
      if (response && response.success && rec) {
        const updated = { ...rec, id: Number(rec.id) };
        const index = vaultData.findIndex(l => l.id === id);
        if (index > -1) vaultData[index] = updated;
        applyFilterAndRender();
        closeModal();
        showToast(t('toastUpdated', 'Entry updated'), 'success');
      } else {
        showToast((response && response.error) || t('errActionFailed', 'The action could not be completed'), 'error');
      }
    }
  );
}

// ===================================
// Link Actions
// ===================================

// Only navigate to http(s) URLs. New entries are validated on save, but a
// legacy record could still hold a scriptable scheme (javascript:/data:); this
// is the last gate before the URL is ever handed to the browser.
function isHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

// Open asks the service worker for the plaintext url (openLink protocol:
// it enforces time-lock, increments openCount, and may auto-delete on the
// last allowed open). We open the returned url in a real browser tab.
function openLink(link, background = false) {
  if (!link || isLocked(link)) return;
  sendMessage({ action: 'openLink', id: link.id }, (response) => {
    if (response && response.success && response.url) {
      if (!isHttpUrl(response.url)) {
        showToast(t('toastUrlInvalid', 'Invalid URL'), 'error');
        return;
      }
      if (chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: response.url, active: !background });
      } else {
        window.open(response.url, '_blank');
      }
      // The open may have consumed the last allowed open -> refresh from worker.
      refreshLinks();
    } else {
      showToast((response && response.error) || t('toastDecryptError', 'Could not decrypt'), 'error');
    }
  });
}

function refreshLinks() {
  const query = searchInput.value.trim();
  sendMessage({ action: 'getLinks', query: query || undefined }, (response) => {
    if (response && response.success) {
      vaultData = normalizeLinks(response.links);
      applyFilterAndRender();
    }
  });
}

function shareLink(link) {
  if (!link || isLocked(link)) return;
  openShareDialog({
    type: entryType(link),
    url: link.url || '',
    title: link.title || '',
    body: link.body || '',
    username: link.username || '',
    cipher: link.cipher || 'none'
  });
}

// Copy the entry's main content: a link's URL, a note's body, or a password's
// secret. All copies are auto-cleared after 30s while the popup stays open;
// secrets get an explicit "will auto-clear" toast.
function copyMain(link) {
  if (!link || isLocked(link)) return;
  const type = entryType(link);
  if (type === 'password') {
    if (!link.body) return;
    copyToClipboard(link.body, t('copiedAutoClear', 'Copied — clipboard clears in 30 s'));
  } else if (type === 'note') {
    if (!link.body) return;
    copyToClipboard(link.body, t('copiedAutoClear', 'Copied — clipboard clears in 30 s'));
  } else {
    if (!link.url) return;
    copyToClipboard(link.url, t('toastCopied', 'URL copied to clipboard'));
  }
}

function copyUsername(link) {
  if (!link || isLocked(link) || !link.username) return;
  copyToClipboard(link.username, t('copiedAutoClear', 'Copied — clipboard clears in 30 s'));
}

function copyToClipboard(text, message) {
  const toastMsg = message || t('toastCopied', 'URL copied to clipboard');
  navigator.clipboard.writeText(text).then(() => {
    showToast(toastMsg, 'success');
    scheduleClipboardClear();
  }).catch(() => {
    fallbackCopyToClipboard(text);
    showToast(toastMsg, 'success');
    scheduleClipboardClear();
  });
}

function fallbackCopyToClipboard(text) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function scheduleClipboardClear() {
  clipboardDirty = true;
  if (clipboardTimer) clearTimeout(clipboardTimer);
  clipboardTimer = setTimeout(clearClipboard, 30000);
}

// Only wipes the clipboard when WE put something there that is still pending
// a clear — closing the popup must never destroy unrelated user clipboard data.
function clearClipboard() {
  if (!clipboardDirty) return;
  clipboardDirty = false;
  if (clipboardTimer) {
    clearTimeout(clipboardTimer);
    clipboardTimer = null;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText('').catch(() => {});
  }
}

function toggleCipher(link) {
  const newCipher = (link.cipher && link.cipher !== 'none') ? 'none' : 'caesar';
  updateLinkCipher(link, newCipher);
}

function cycleCipher(link) {
  const currentIndex = CIPHERS.indexOf(link.cipher || 'none');
  const newCipher = CIPHERS[(currentIndex + 1) % CIPHERS.length];
  updateLinkCipher(link, newCipher);
}

function updateLinkCipher(link, newCipher) {
  sendMessage(
    { action: 'updateLink', id: link.id, updates: { cipher: newCipher } },
    (response) => {
      if (response && response.success && response.link) {
        const updated = { ...response.link, id: Number(response.link.id) };
        const index = vaultData.findIndex(l => l.id === link.id);
        if (index > -1) vaultData[index] = updated;
        applyFilterAndRender();
        showToast(
          newCipher === 'none'
            ? t('toastCipherRemoved', 'Cipher removed')
            : t('toastCipherApplied', 'Cipher applied'),
          'success'
        );
      } else {
        showToast((response && response.error) || t('errActionFailed', 'The action could not be completed'), 'error');
      }
    }
  );
}

function confirmDeleteLink(link) {
  if (!link) return;
  const title = isLocked(link) ? t('badgeLocked', 'LOCKED') : (link.title || '');
  const msg = t('confirmDelete', 'Delete "{title}"?').replace('{title}', title);
  if (confirm(msg)) {
    deleteLink(link);
  }
}

function deleteLink(link) {
  sendMessage({ action: 'deleteLink', id: link.id }, (response) => {
    if (response && response.success) {
      vaultData = vaultData.filter(l => l.id !== link.id);
      if (selectedLinkId === link.id) selectedLinkId = null;
      applyFilterAndRender();
      showToast(t('toastDeleted', 'Link deleted'), 'success');
    } else {
      showToast((response && response.error) || t('errActionFailed', 'The action could not be completed'), 'error');
    }
  });
}

// ===================================
// Decoy Password Dialog
// ===================================

// Build one editable "fake link" row (URL + Title + remove). DOM nodes only.
function addDecoyRow(url = '', title = '') {
  const row = document.createElement('div');
  row.className = 'decoy-link-row';

  const urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.className = 'decoy-url';
  urlInput.placeholder = 'https://example.com';
  urlInput.value = url;

  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.className = 'decoy-title';
  titleInput.placeholder = t('labelTitle', 'Title');
  titleInput.value = title;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'decoy-remove';
  remove.setAttribute('aria-label', t('decoyRemoveAria', 'Remove'));
  remove.textContent = '×';
  remove.addEventListener('click', () => row.remove());

  row.append(urlInput, titleInput, remove);
  decoyLinksContainer.appendChild(row);
  return row;
}

// Collect the non-empty fake links the user entered.
function collectDecoyLinks() {
  const links = [];
  decoyLinksContainer.querySelectorAll('.decoy-link-row').forEach((row) => {
    const url = row.querySelector('.decoy-url').value.trim();
    const title = row.querySelector('.decoy-title').value.trim();
    if (url) links.push({ url, title });
  });
  return links;
}

function openDecoyModal() {
  decoyForm.reset();
  clearDecoyError();
  // Live strength feedback on the decoy password (idempotent).
  attachStrengthMeter(decoyNewInput);
  // Start with two empty rows so the option is visible and inviting.
  decoyLinksContainer.replaceChildren();
  addDecoyRow();
  addDecoyRow();
  decoyModal.classList.remove('hidden');
  decoyCurrentInput.focus();
}

function closeDecoyModal() {
  decoyModal.classList.add('hidden');
  decoyForm.reset();
  clearDecoyError();
}

function clearDecoyError() {
  decoyError.textContent = '';
  decoyError.classList.add('hidden');
}

function showDecoyError(msg) {
  decoyError.textContent = msg;
  decoyError.classList.remove('hidden');
}

function handleSetDecoy(e) {
  e.preventDefault();
  const current = decoyCurrentInput.value;
  const next = decoyNewInput.value;
  const confirmPw = decoyConfirmInput.value;

  if (!current || !next || !confirmPw) {
    showDecoyError(t('toastFieldsRequired', 'Please complete all fields'));
    return;
  }
  if (next !== confirmPw) {
    showDecoyError(t('decoyMismatch', 'Passwords do not match'));
    return;
  }
  if (next === current) {
    showDecoyError(t('decoyEqualReal', 'Decoy password must differ from your real password'));
    return;
  }

  const decoyLinks = collectDecoyLinks();

  sendMessage(
    { action: 'setDecoyPassword', currentPassword: current, decoyPassword: next, decoyLinks },
    (response) => {
      if (response && response.success) {
        closeDecoyModal();
        showToast(t('decoyOk', 'Decoy password set'), 'success');
      } else {
        const raw = (response && response.error) || '';
        if (/differ/i.test(raw)) {
          showDecoyError(t('decoyEqualReal', 'Decoy password must differ from your real password'));
        } else {
          showDecoyError(raw || t('errIncorrectPassword', 'Incorrect password'));
        }
      }
    }
  );
}

// ===================================
// Keyboard Shortcuts (single handler, metaKey-aware)
// ===================================

function anyModalOpen() {
  return !addFormModal.classList.contains('hidden') ||
    !decoyModal.classList.contains('hidden') ||
    !helpModal.classList.contains('hidden') ||
    !donateModal.classList.contains('hidden') ||
    !exportModal.classList.contains('hidden') ||
    !importBackupModal.classList.contains('hidden');
}

function handleKeyDown(e) {
  const key = e.key;
  const isInputField =
    e.target.tagName === 'INPUT' ||
    e.target.tagName === 'TEXTAREA' ||
    e.target.tagName === 'SELECT' ||
    e.target.isContentEditable;

  // Escape: close modals -> context menu -> header menu -> search
  if (key === 'Escape') {
    if (!addFormModal.classList.contains('hidden')) closeModal();
    else if (!decoyModal.classList.contains('hidden')) closeDecoyModal();
    else if (!helpModal.classList.contains('hidden')) helpModal.classList.add('hidden');
    else if (!donateModal.classList.contains('hidden')) closeDonateModal();
    else if (!exportModal.classList.contains('hidden')) closeExportModal();
    else if (!importBackupModal.classList.contains('hidden')) closeImportBackupModal();
    else if (!contextMenu.classList.contains('hidden')) hideContextMenu();
    else if (!headerMenu.classList.contains('hidden')) closeHeaderMenu();
    else if (searchInput.value) { clearSearch(); searchInput.blur(); }
    return;
  }

  const mod = e.ctrlKey || e.metaKey;

  // Modifier shortcuts (work even while typing)
  if (mod && !e.shiftKey && !e.altKey) {
    const lower = key.toLowerCase();
    if (lower === 'n') {
      e.preventDefault();
      if (isUnlocked && !anyModalOpen()) openLinkForm();
      else if (isUnlocked && !addFormModal.classList.contains('hidden')) closeModal();
      return;
    }
    if (lower === 'l') {
      e.preventDefault();
      if (isUnlocked) lockVault();
      return;
    }
    if (lower === 'f') {
      e.preventDefault();
      if (isUnlocked) { searchInput.focus(); searchInput.select(); }
      return;
    }
  }

  // Navigation shortcuts only when unlocked, no modifier, and not typing
  if (!isUnlocked || isInputField || mod || anyModalOpen()) return;

  switch (key) {
    case 'ArrowUp':
      e.preventDefault();
      navigateLinkList(-1);
      break;
    case 'ArrowDown':
      e.preventDefault();
      navigateLinkList(1);
      break;
    case 'Home':
      e.preventDefault();
      jumpToEdge(0);
      break;
    case 'End':
      e.preventDefault();
      jumpToEdge(filteredLinks.length - 1);
      break;
    case 'Delete': {
      e.preventDefault();
      const link = getLinkById(selectedLinkId);
      if (link) confirmDeleteLink(link);
      break;
    }
    case 'Tab': {
      const link = getLinkById(selectedLinkId);
      if (link && !isLocked(link) && entryType(link) === 'link') {
        e.preventDefault();
        cycleCipher(link);
      }
      break;
    }
    case '/':
      e.preventDefault();
      searchInput.focus();
      break;
    default:
      // Lowercase 'c' copies selected link's url
      if (key.toLowerCase() === 'c' && selectedLinkId != null) {
        const link = getLinkById(selectedLinkId);
        if (link && !isLocked(link)) {
          e.preventDefault();
          copyMain(link);
        }
      }
      break;
  }
}

function navigateLinkList(direction) {
  if (filteredLinks.length === 0) return;
  const currentIndex = getFilteredIndex(selectedLinkId);
  let newIndex;
  if (currentIndex === -1) {
    newIndex = direction > 0 ? 0 : filteredLinks.length - 1;
  } else {
    newIndex = currentIndex + direction;
    if (newIndex < 0) newIndex = 0;
    if (newIndex >= filteredLinks.length) newIndex = filteredLinks.length - 1;
  }
  selectedLinkId = filteredLinks[newIndex].id;
  renderAndScrollToSelected();
}

function jumpToEdge(index) {
  if (filteredLinks.length === 0) return;
  const i = Math.max(0, Math.min(index, filteredLinks.length - 1));
  selectedLinkId = filteredLinks[i].id;
  renderAndScrollToSelected();
}

// ===================================
// Toast Notifications
// Container spans the popup width; capped at <=2 concurrent.
// Built with DOM APIs / textContent - no innerHTML, no injection surface.
// ===================================

const TOAST_GLYPHS = {
  success: '✓', // check
  error: '✗',   // cross
  warning: '⚠', // warning sign
  info: 'ℹ'     // info
};

function showToast(message, type = 'info') {
  // Cap to <=2 concurrent toasts: remove the oldest before adding a new one.
  const existing = toastContainer.querySelectorAll('.toast');
  for (let i = 0; i <= existing.length - 2; i++) {
    existing[i].remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  const icon = document.createElement('span');
  icon.className = 'toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = TOAST_GLYPHS[type] || TOAST_GLYPHS.info;

  const msg = document.createElement('span');
  msg.className = 'toast-message';
  msg.textContent = message;

  toast.append(icon, msg);
  toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('hiding');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}
