/**
 * Caja Fuerte - Main Vault Orchestrator
 * Coordinates crypto, storage, and session management.
 *
 * This module contains NO cryptography of its own. All AES/PBKDF2 work lives in
 * ./crypto.js. Password verification uses a sentinel (trial-decrypt of a known
 * plaintext) rather than any stored password hash.
 */

import { deriveKey, encrypt, decrypt, generateSalt } from './crypto.js';
import * as storage from './storage.js';
import * as session from './session.js';
import { createBackup, parseBackup } from './backup.js';

// Storage keys (chrome.storage.local)
const SALT_KEY = 'vaultSalt';
const CHECK_KEY = 'vaultCheck';
const SALT_DECOY_KEY = 'vaultSaltDecoy';
const CHECK_DECOY_KEY = 'vaultCheckDecoy';
const SCHEMA_VERSION_KEY = 'vaultSchemaVersion';
const SCHEMA_VERSION = 2;

// Sentinel plaintext used to verify the master password without storing a hash.
// Shared by both slots: safe because each slot has an independent key + random
// IV, so the two stored sentinel ciphertexts never collide.
const SENTINEL = 'caja-fuerte-ok';

// Innocuous bookmarks seeded into the decoy slot at init (and on decoy reset)
// so the on-disk shape is identical whether or not the user ever uses the decoy.
const DECOY_SEED_LINKS = [
  { url: 'https://www.wikipedia.org', title: 'Wikipedia' },
  { url: 'https://www.openstreetmap.org', title: 'Maps' },
  { url: 'https://news.ycombinator.com', title: 'News' }
];

// In-memory state (re-initialized on service-worker respawn).
let storedSalt = null; // Uint8Array (32 bytes) - REAL slot salt
// Cached `setupComplete` flag (= the REAL slot sentinel exists). Kept in memory
// so getState() can stay synchronous (the service worker calls it without
// awaiting). Seeded from storage in initVault() and flipped true once the real
// slot is created on first unlock.
let setupComplete = false;

// ---------------------------------------------------------------------------
// Base64 helpers for the salt (Uint8Array <-> base64 string).
// ---------------------------------------------------------------------------

function uint8ArrayToBase64(array) {
  let binary = '';
  for (let i = 0; i < array.length; i++) {
    binary += String.fromCharCode(array[i]);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Record shaping
// ---------------------------------------------------------------------------

/**
 * Decrypt a stored record into the full plaintext shape returned to the UI.
 * @param {Object} record - Raw IndexedDB record
 * @param {CryptoKey} key - Session key
 * @returns {Promise<Object>} Full decrypted record with policy metadata
 */
async function decryptRecord(record, key) {
  const url = await decrypt(record.encryptedUrl, key);
  const title = record.encryptedTitle
    ? await decrypt(record.encryptedTitle, key)
    : '';

  return {
    id: record.id,
    url,
    title,
    cipher: record.cipher || 'none',
    tags: record.tags || [],
    expiresAt: record.expiresAt != null ? record.expiresAt : null,
    maxOpens: record.maxOpens != null ? record.maxOpens : null,
    openCount: typeof record.openCount === 'number' ? record.openCount : 0,
    unlockAt: record.unlockAt != null ? record.unlockAt : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

/**
 * Build the redacted stub returned for a time-locked record. Contains NO
 * url/title and the record is never decrypted while still locked.
 * @param {Object} record - Raw IndexedDB record
 * @returns {Object} { id, locked:true, unlockAt, cipher, tags, createdAt, updatedAt }
 */
function lockedStub(record) {
  return {
    id: record.id,
    locked: true,
    unlockAt: record.unlockAt,
    cipher: record.cipher || 'none',
    tags: record.tags || [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

/**
 * Generate a random throwaway decoy password (never shown to the user). Used
 * to seed the decoy slot at init so the slot exists unconditionally.
 * Uses crypto.getRandomValues only (no crypto.subtle in this module).
 * @returns {string} base64 of 24 random bytes
 */
function generateThrowawayPassword() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return uint8ArrayToBase64(bytes);
}

/**
 * Seed the innocuous decoy bookmarks under a given decoy key. Each record is
 * stamped slot='decoy'. Encryption uses ./crypto.js (AES-256-GCM).
 * @param {CryptoKey} decoyKey
 */
async function seedDecoyLinks(decoyKey, links = DECOY_SEED_LINKS) {
  for (const seed of links) {
    const encryptedUrl = await encrypt(seed.url, decoyKey);
    const encryptedTitle = await encrypt(seed.title, decoyKey);
    await storage.addLink({
      encryptedUrl,
      encryptedTitle,
      cipher: 'none',
      tags: [],
      slot: 'decoy',
      expiresAt: null,
      maxOpens: null,
      openCount: 0,
      unlockAt: null
    });
  }
}

// ---------------------------------------------------------------------------
// Vault lifecycle
// ---------------------------------------------------------------------------

/**
 * Initialize the vault - set up storage, session, and the persistent salt.
 * @returns {Promise<void>}
 */
async function initVault() {
  try {
    await storage.openDatabase();
    session.init();

    // --- REAL slot salt: load or generate (persisted base64). ---
    const saltResult = await chrome.storage.local.get(SALT_KEY);
    if (saltResult[SALT_KEY]) {
      storedSalt = base64ToUint8Array(saltResult[SALT_KEY]);
    } else {
      storedSalt = generateSalt();
      await chrome.storage.local.set({
        [SALT_KEY]: uint8ArrayToBase64(storedSalt)
      });
    }

    // --- DECOY slot: provision UNCONDITIONALLY at init. ---
    // If the decoy slot has never been set up, generate an independent salt,
    // derive a key from a random throwaway password, store the decoy sentinel,
    // and seed innocuous bookmarks. This keeps the on-disk shape identical
    // whether or not the user ever sets a real decoy password.
    const decoyResult = await chrome.storage.local.get(SALT_DECOY_KEY);
    if (!decoyResult[SALT_DECOY_KEY]) {
      const decoySalt = generateSalt();
      const throwawayPw = generateThrowawayPassword();
      const decoyKey = await deriveKey(throwawayPw, decoySalt);
      const encryptedSentinel = await encrypt(SENTINEL, decoyKey);

      await chrome.storage.local.set({
        [SALT_DECOY_KEY]: uint8ArrayToBase64(decoySalt),
        [CHECK_DECOY_KEY]: encryptedSentinel
      });

      await seedDecoyLinks(decoyKey);
    }

    // Record the data-model version.
    await chrome.storage.local.set({ [SCHEMA_VERSION_KEY]: SCHEMA_VERSION });

    // Seed the cached setupComplete flag (= REAL slot sentinel exists).
    const checkResult = await chrome.storage.local.get(CHECK_KEY);
    setupComplete = Boolean(checkResult[CHECK_KEY]);
  } catch (error) {
    throw new Error(`Failed to initialize vault: ${error.message}`);
  }
}

/**
 * Unlock the vault with the master password.
 * Verification is sentinel-based: on first unlock the sentinel is encrypted and
 * stored; on later unlocks the stored sentinel is trial-decrypted.
 * @param {string} password - Master password
 * @returns {Promise<Array>} Decrypted links array
 */
async function unlockVault(password) {
  if (!password) {
    throw new Error('Password is required');
  }

  if (!storedSalt) {
    throw new Error('Vault not initialized');
  }

  const stored = await chrome.storage.local.get([
    CHECK_KEY,
    SALT_DECOY_KEY,
    CHECK_DECOY_KEY
  ]);

  // --- First-ever unlock: no real sentinel yet => this creates the REAL slot. ---
  if (!stored[CHECK_KEY]) {
    const keyReal = await deriveKey(password, storedSalt);
    const encryptedSentinel = await encrypt(SENTINEL, keyReal);
    await chrome.storage.local.set({ [CHECK_KEY]: encryptedSentinel });
    setupComplete = true;

    session.setSessionKey(keyReal, 'real');
    session.recordActivity();
    return getLinks();
  }

  // --- Existing vault: trial REAL, then DECOY. ---
  // Timing uniformity: ALWAYS run BOTH derivations (real + decoy) before we
  // decide success/failure, so a wrong password takes the same time regardless
  // of which slot (if any) it would match.
  const keyReal = await deriveKey(password, storedSalt);

  const decoySalt = stored[SALT_DECOY_KEY]
    ? base64ToUint8Array(stored[SALT_DECOY_KEY])
    : null;
  const keyDecoy = decoySalt ? await deriveKey(password, decoySalt) : null;

  // Trial REAL slot.
  let realOk = false;
  try {
    realOk = (await decrypt(stored[CHECK_KEY], keyReal)) === SENTINEL;
  } catch (error) {
    realOk = false;
  }

  // Trial DECOY slot (always evaluated, even if real matched, for uniformity).
  let decoyOk = false;
  if (keyDecoy && stored[CHECK_DECOY_KEY]) {
    try {
      decoyOk = (await decrypt(stored[CHECK_DECOY_KEY], keyDecoy)) === SENTINEL;
    } catch (error) {
      decoyOk = false;
    }
  }

  let key;
  let slot;
  if (realOk) {
    key = keyReal;
    slot = 'real';
  } else if (decoyOk) {
    key = keyDecoy;
    slot = 'decoy';
  } else {
    throw new Error('Incorrect password');
  }

  // Hand the derived key + active slot to the session module; it owns the
  // unlocked state + auto-lock timer and does NOT re-derive the key.
  session.setSessionKey(key, slot);
  session.recordActivity();

  // Return the swept + decrypted links for the active slot.
  return getLinks();
}

/**
 * Lock the vault - clears the in-memory session key and resets state.
 */
function lockVault() {
  session.lock();
}

// ---------------------------------------------------------------------------
// Link CRUD
// ---------------------------------------------------------------------------

// Only http(s) URLs may be stored or opened. Mirrors sanitizeDecoyLinks so the
// real path cannot persist a scriptable scheme (javascript:, data:, ...).
function assertAllowedUrl(url) {
  let ok = false;
  try {
    const u = new URL(url);
    ok = u.protocol === 'http:' || u.protocol === 'https:';
  } catch (_e) {
    ok = false;
  }
  if (!ok) {
    throw new Error('Only http(s) URLs are allowed');
  }
}

// Slot isolation: fetch a record by id and reject it unless it belongs to the
// active session slot. Both slots share one autoIncrement id space, so without
// this guard a decoy (duress) session could delete/mutate real-slot records by
// guessing ids. A cross-slot id returns the SAME 'Link not found' error as a
// missing id, so it never reveals that the other slot holds that entry.
async function requireActiveSlotRecord(id) {
  const record = await storage.getLink(id);
  if (!record) {
    throw new Error('Link not found');
  }
  const activeSlot = session.getActiveSlot() || 'real';
  // Legacy records created before slot stamping default to 'real'.
  const recordSlot = record.slot || 'real';
  if (recordSlot !== activeSlot) {
    throw new Error('Link not found');
  }
  return record;
}

/**
 * Add a new link to the vault.
 * @param {Object} linkData - { url, title, cipher, expiresAt?, maxOpens?, unlockAt? }
 * @returns {Promise<Object>} The full decrypted record (with numeric id)
 */
async function addLink(linkData) {
  if (!session.isUnlocked()) {
    throw new Error('Vault is locked');
  }

  if (!linkData || !linkData.url) {
    throw new Error('URL is required');
  }

  assertAllowedUrl(linkData.url);

  const key = session.getSessionKey();
  if (!key) {
    throw new Error('Session key not available');
  }

  const title = typeof linkData.title === 'string' ? linkData.title : '';

  const encryptedUrl = await encrypt(linkData.url, key);
  const encryptedTitle = await encrypt(title, key);

  const id = await storage.addLink({
    encryptedUrl,
    encryptedTitle,
    cipher: linkData.cipher || 'none',
    tags: linkData.tags || [],
    // Stamp the active slot so per-slot partition/sweep works without decrypting.
    slot: session.getActiveSlot() || 'real',
    // New policy fields default to null/0 when absent (back-compatible).
    expiresAt: linkData.expiresAt != null ? linkData.expiresAt : null,
    maxOpens: linkData.maxOpens != null ? linkData.maxOpens : null,
    openCount: 0,
    unlockAt: linkData.unlockAt != null ? linkData.unlockAt : null
  });

  session.recordActivity();

  // Read back the stored record so the returned shape is authoritative.
  const record = await storage.getLink(id);
  // Mirror the getLinks sweep: a time-locked entry comes back as a redacted
  // stub so the UI shows "Locked until <date>" immediately after save/update,
  // never the url/title before the unlock date.
  if (record.unlockAt && Date.now() < record.unlockAt) {
    return lockedStub(record);
  }
  return decryptRecord(record, key);
}

/**
 * Get all links, or those matching a query (matched against decrypted fields).
 * @param {string} [query] - Optional search query
 * @returns {Promise<Array>} Full decrypted records
 */
async function getLinks(query = null) {
  if (!session.isUnlocked()) {
    throw new Error('Vault is locked');
  }

  const key = session.getSessionKey();
  if (!key) {
    throw new Error('Session key not available');
  }

  const slot = session.getActiveSlot() || 'real';

  // Only ever touch the active slot's records (per-slot partition).
  const records = await storage.getLinksBySlot(slot);

  // --- Policy sweep ---
  const now = Date.now();
  const results = [];
  for (const record of records) {
    const expired = record.expiresAt && now >= record.expiresAt;
    const maxedOut =
      record.maxOpens != null &&
      (typeof record.openCount === 'number' ? record.openCount : 0) >= record.maxOpens;

    if (expired || maxedOut) {
      // Hard-delete on expiry / open-budget exhaustion; exclude from results.
      await storage.deleteLink(record.id);
      continue;
    }

    if (record.unlockAt && now < record.unlockAt) {
      // Time-locked: redacted stub, do NOT decrypt.
      results.push(lockedStub(record));
      continue;
    }

    // Otherwise: decrypt + include the full record.
    results.push(await decryptRecord(record, key));
  }

  session.recordActivity();

  if (query && typeof query === 'string') {
    const q = query.toLowerCase().trim();
    if (q) {
      // Query filter runs AFTER the sweep, over decrypted fields only. Locked
      // stubs have no url/title so they never match a non-empty query.
      return results.filter((link) => {
        if (link.locked) {
          return false;
        }
        const url = (link.url || '').toLowerCase();
        const title = (link.title || '').toLowerCase();
        const tags = (link.tags || []).join(' ').toLowerCase();
        return url.includes(q) || title.includes(q) || tags.includes(q);
      });
    }
  }

  return results;
}

/**
 * Update a link in the vault.
 * @param {number} id - Numeric link id
 * @param {Object} updates - { url?, title?, cipher?, expiresAt?, maxOpens?, unlockAt? }
 * @returns {Promise<Object>} The full updated decrypted record
 */
async function updateLink(id, updates) {
  if (!session.isUnlocked()) {
    throw new Error('Vault is locked');
  }

  if (typeof id !== 'number') {
    throw new Error('Valid link ID is required');
  }

  if (!updates || typeof updates !== 'object') {
    throw new Error('Valid updates object is required');
  }

  const key = session.getSessionKey();
  if (!key) {
    throw new Error('Session key not available');
  }

  // Slot isolation: never mutate a record that belongs to another slot.
  await requireActiveSlotRecord(id);

  const encryptedUpdates = {};

  if (typeof updates.url === 'string') {
    assertAllowedUrl(updates.url);
    encryptedUpdates.encryptedUrl = await encrypt(updates.url, key);
  }

  if (typeof updates.title === 'string') {
    encryptedUpdates.encryptedTitle = await encrypt(updates.title, key);
  }

  if (typeof updates.cipher === 'string') {
    encryptedUpdates.cipher = updates.cipher;
  }

  if (Array.isArray(updates.tags)) {
    encryptedUpdates.tags = updates.tags;
  }

  // Plaintext policy fields (back-compatible: only applied when present).
  if ('expiresAt' in updates) {
    encryptedUpdates.expiresAt = updates.expiresAt != null ? updates.expiresAt : null;
  }
  if ('maxOpens' in updates) {
    encryptedUpdates.maxOpens = updates.maxOpens != null ? updates.maxOpens : null;
  }
  if ('unlockAt' in updates) {
    encryptedUpdates.unlockAt = updates.unlockAt != null ? updates.unlockAt : null;
  }

  await storage.updateLink(id, encryptedUpdates);

  session.recordActivity();

  // Return the full updated record so the UI never needs a refetch.
  const record = await storage.getLink(id);
  // Mirror the getLinks sweep: a time-locked entry comes back as a redacted
  // stub so the UI shows "Locked until <date>" immediately after save/update,
  // never the url/title before the unlock date.
  if (record.unlockAt && Date.now() < record.unlockAt) {
    return lockedStub(record);
  }
  return decryptRecord(record, key);
}

/**
 * Delete a link from the vault.
 * @param {number} id - Numeric link id
 * @returns {Promise<boolean>}
 */
async function deleteLink(id) {
  if (!session.isUnlocked()) {
    throw new Error('Vault is locked');
  }

  if (typeof id !== 'number') {
    throw new Error('Valid link ID is required');
  }

  // Slot isolation: never delete a record that belongs to another slot.
  await requireActiveSlotRecord(id);

  const result = await storage.deleteLink(id);
  session.recordActivity();
  return result;
}

/**
 * Open a link: enforce the policy, increment the open counter, and return the
 * decrypted url. Refuses time-locked records. Hard-deletes the record when its
 * maxOpens budget is reached by THIS open.
 * @param {number} id - Numeric link id
 * @returns {Promise<{url:string}>}
 */
async function openLink(id) {
  if (!session.isUnlocked()) {
    throw new Error('Vault is locked');
  }

  if (typeof id !== 'number') {
    throw new Error('Valid link ID is required');
  }

  const key = session.getSessionKey();
  if (!key) {
    throw new Error('Session key not available');
  }

  // Slot isolation: a cross-slot id must never reach the expiry/maxOpens sweep
  // below (which hard-deletes BEFORE decrypting), so a decoy session can never
  // destroy a real-slot record.
  const record = await requireActiveSlotRecord(id);

  const now = Date.now();

  // Already expired or over budget: hard-delete and refuse.
  const expired = record.expiresAt && now >= record.expiresAt;
  const maxedOut =
    record.maxOpens != null &&
    (typeof record.openCount === 'number' ? record.openCount : 0) >= record.maxOpens;
  if (expired || maxedOut) {
    await storage.deleteLink(id);
    throw new Error('Link not found');
  }

  // Time-locked: refuse (do not decrypt / open while locked).
  if (record.unlockAt && now < record.unlockAt) {
    throw new Error('Link is time-locked');
  }

  // Decrypt the url for the caller.
  const url = await decrypt(record.encryptedUrl, key);

  // Increment the open counter.
  const newOpenCount = (typeof record.openCount === 'number' ? record.openCount : 0) + 1;

  // If this open exhausts the budget, hard-delete the record; otherwise persist
  // the incremented counter.
  if (record.maxOpens != null && newOpenCount >= record.maxOpens) {
    await storage.deleteLink(id);
  } else {
    await storage.updateLink(id, { openCount: newOpenCount });
  }

  session.recordActivity();
  return { url };
}

// ---------------------------------------------------------------------------
// Encrypted backup (export / import)
// ---------------------------------------------------------------------------

/**
 * Export the ACTIVE slot's links as a self-contained, passphrase-encrypted
 * backup string (CFB1). The backup is sealed under a passphrase the user
 * chooses, independent of the master key, so it can be restored on a fresh
 * install. Time-locked entries are included in full (the owner is exporting
 * their own data with their session key).
 * @param {string} passphrase
 * @returns {Promise<{backup:string, count:number}>}
 */
async function exportVault(passphrase) {
  if (!session.isUnlocked()) throw new Error('Vault is locked');
  if (!passphrase) throw new Error('Passphrase is required');

  const key = session.getSessionKey();
  if (!key) throw new Error('Session key not available');

  const slot = session.getActiveSlot() || 'real';
  const records = await storage.getLinksBySlot(slot);

  const links = [];
  for (const record of records) {
    const r = await decryptRecord(record, key);
    links.push({
      url: r.url,
      title: r.title,
      cipher: r.cipher,
      tags: r.tags,
      expiresAt: r.expiresAt,
      maxOpens: r.maxOpens,
      openCount: r.openCount,
      unlockAt: r.unlockAt
    });
  }

  const payload = { v: 1, exportedAt: Date.now(), count: links.length, links };
  const backup = await createBackup(payload, passphrase);
  session.recordActivity();
  return { backup, count: links.length };
}

/**
 * Import a CFB1 backup into the ACTIVE slot, re-encrypting every link under the
 * current session key. Invalid/non-http(s) entries are skipped. Adds the links
 * (a restore/merge, not a replace), so importing into a fresh vault restores it.
 * @param {string} text - CFB1 backup string
 * @param {string} passphrase
 * @returns {Promise<{imported:number, skipped:number}>}
 */
async function importVault(text, passphrase) {
  if (!session.isUnlocked()) throw new Error('Vault is locked');

  const key = session.getSessionKey();
  if (!key) throw new Error('Session key not available');

  const payload = await parseBackup(text, passphrase);

  let imported = 0;
  let skipped = 0;
  for (const l of payload.links) {
    if (!l || typeof l.url !== 'string') { skipped++; continue; }
    try {
      assertAllowedUrl(l.url);
    } catch (_e) {
      skipped++;
      continue;
    }
    const title = typeof l.title === 'string' ? l.title : '';
    const encryptedUrl = await encrypt(l.url, key);
    const encryptedTitle = await encrypt(title, key);
    await storage.addLink({
      encryptedUrl,
      encryptedTitle,
      cipher: typeof l.cipher === 'string' ? l.cipher : 'none',
      tags: Array.isArray(l.tags) ? l.tags : [],
      slot: session.getActiveSlot() || 'real',
      expiresAt: l.expiresAt != null ? l.expiresAt : null,
      maxOpens: l.maxOpens != null ? l.maxOpens : null,
      openCount: typeof l.openCount === 'number' ? l.openCount : 0,
      unlockAt: l.unlockAt != null ? l.unlockAt : null
    });
    imported++;
  }

  session.recordActivity();
  return { imported, skipped };
}

// ---------------------------------------------------------------------------
// Decoy (duress) slot management
// ---------------------------------------------------------------------------

/**
 * Set (or reset) the decoy password. Verifies the supplied REAL password opens
 * the real slot, rejects a decoy equal to the real password, regenerates the
 * decoy salt + sentinel under the new decoy password, wipes all decoy records,
 * and re-seeds the innocuous links.
 * @param {string} currentRealPw
 * @param {string} newDecoyPw
 * @returns {Promise<boolean>}
 */
/**
 * Validate a user-provided list of decoy ("fake") links. Keeps only entries
 * with a valid http(s) URL; titles default to the URL. Falls back to the
 * built-in innocuous seeds when nothing usable is supplied, so the decoy slot
 * is never empty (an empty vault under duress looks suspicious).
 * @param {Array<{url:string,title?:string}>|null} links
 * @returns {Array<{url:string,title:string}>}
 */
function sanitizeDecoyLinks(links) {
  if (!Array.isArray(links)) return DECOY_SEED_LINKS;
  const out = [];
  for (const l of links) {
    if (!l || typeof l.url !== 'string') continue;
    const url = l.url.trim();
    if (!url) continue;
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    } catch (_e) {
      continue;
    }
    const title = (typeof l.title === 'string' && l.title.trim()) ? l.title.trim() : url;
    out.push({ url, title });
  }
  return out.length ? out : DECOY_SEED_LINKS;
}

async function setDecoyPassword(currentRealPw, newDecoyPw, decoyLinks = null) {
  if (!currentRealPw || !newDecoyPw) {
    throw new Error('Password is required');
  }

  if (newDecoyPw === currentRealPw) {
    throw new Error('Decoy must differ from real password');
  }

  if (!storedSalt) {
    throw new Error('Vault not initialized');
  }

  // Verify currentRealPw opens the REAL slot via the sentinel.
  const stored = await chrome.storage.local.get(CHECK_KEY);
  if (!stored[CHECK_KEY]) {
    throw new Error('Incorrect password');
  }
  const keyReal = await deriveKey(currentRealPw, storedSalt);
  let realOk = false;
  try {
    realOk = (await decrypt(stored[CHECK_KEY], keyReal)) === SENTINEL;
  } catch (error) {
    realOk = false;
  }
  if (!realOk) {
    throw new Error('Incorrect password');
  }

  // Regenerate the decoy slot under the new decoy password.
  const decoySalt = generateSalt();
  const decoyKey = await deriveKey(newDecoyPw, decoySalt);
  const encryptedSentinel = await encrypt(SENTINEL, decoyKey);

  await chrome.storage.local.set({
    [SALT_DECOY_KEY]: uint8ArrayToBase64(decoySalt),
    [CHECK_DECOY_KEY]: encryptedSentinel
  });

  // Wipe every existing decoy record, then re-seed under the new decoy key.
  // Use the caller's custom "fake" links when provided (for realism), else the
  // built-in innocuous seeds.
  await storage.deleteLinksBySlot('decoy');
  await seedDecoyLinks(decoyKey, sanitizeDecoyLinks(decoyLinks));

  if (session.isUnlocked()) {
    session.recordActivity();
  }
  return true;
}

// ---------------------------------------------------------------------------
// State / session info
// ---------------------------------------------------------------------------

/**
 * Get vault state info (safe for the UI). Includes session info fields plus
 * `setupComplete` (= the REAL slot sentinel exists, i.e. the vault has been
 * created). Synchronous: reads the in-memory cached flag (seeded in initVault,
 * flipped true on first-unlock vault creation), so the service worker can call
 * it without awaiting. Never exposes which slot is active.
 * @returns {Object} { isUnlocked, setupComplete, state, remainingTime, autoLockTimeout }
 */
function getState() {
  return {
    ...session.getSessionInfo(),
    setupComplete
  };
}

/**
 * Set the auto-lock timeout.
 * @param {number} milliseconds
 */
function setAutoLockTimeout(milliseconds) {
  session.setAutoLockTimeout(milliseconds);
}

export {
  initVault,
  unlockVault,
  lockVault,
  addLink,
  getLinks,
  updateLink,
  deleteLink,
  openLink,
  setDecoyPassword,
  exportVault,
  importVault,
  getState,
  setAutoLockTimeout
};
