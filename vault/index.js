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
const SCHEMA_VERSION = 3;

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
  const url = record.encryptedUrl ? await decrypt(record.encryptedUrl, key) : '';
  const title = record.encryptedTitle
    ? await decrypt(record.encryptedTitle, key)
    : '';
  const body = record.encryptedBody ? await decrypt(record.encryptedBody, key) : '';
  const username = record.encryptedUsername
    ? await decrypt(record.encryptedUsername, key)
    : '';

  // Tags are stored as one encrypted JSON array (they describe content, so
  // they are never plaintext on disk). A corrupt/legacy value decodes to [].
  let tags = [];
  if (record.encryptedTags) {
    try {
      const parsed = JSON.parse(await decrypt(record.encryptedTags, key));
      if (Array.isArray(parsed)) {
        tags = parsed.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim());
      }
    } catch (_e) {
      tags = [];
    }
  }

  return {
    id: record.id,
    type: record.type === 'note' || record.type === 'password' ? record.type : 'link',
    url,
    title,
    body,
    username,
    cipher: record.cipher || 'none',
    tags,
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
 * url/title and the record is never decrypted while still locked. The policy
 * fields (expiresAt/maxOpens) are included: they are plaintext metadata on
 * disk already, and the edit form needs them so saving a locked entry cannot
 * silently wipe its policies.
 * @param {Object} record - Raw IndexedDB record
 * @returns {Object} { id, locked:true, unlockAt, expiresAt, maxOpens, cipher, tags, createdAt, updatedAt }
 */
function lockedStub(record) {
  return {
    id: record.id,
    type: record.type === 'note' || record.type === 'password' ? record.type : 'link',
    locked: true,
    unlockAt: record.unlockAt,
    expiresAt: record.expiresAt != null ? record.expiresAt : null,
    maxOpens: record.maxOpens != null ? record.maxOpens : null,
    cipher: record.cipher || 'none',
    tags: [],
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
      type: 'link',
      encryptedUrl,
      encryptedTitle,
      encryptedBody: null,
      encryptedUsername: null,
      encryptedTags: null,
      cipher: 'none',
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
    return getEntries();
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
  return getEntries();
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

/**
 * Normalize an entry type. Anything unknown collapses to 'link' so legacy
 * callers keep working.
 * @param {string} type
 * @returns {'link'|'note'|'password'}
 */
function normalizeType(type) {
  return type === 'note' || type === 'password' ? type : 'link';
}

// Display ciphers are cosmetic plaintext metadata persisted on disk; never
// store an arbitrary caller-supplied string.
const ALLOWED_CIPHERS = new Set(['none', 'caesar', 'morse', 'binary', 'atbash']);

function normalizeCipher(cipher) {
  return ALLOWED_CIPHERS.has(cipher) ? cipher : 'none';
}

/**
 * Normalize a tags value to a clean string array (trimmed, non-empty, deduped,
 * max 20 tags / 40 chars each to keep ciphertext bounded).
 * @param {*} tags
 * @returns {string[]}
 */
function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const out = [];
  for (const t of tags) {
    if (typeof t !== 'string') continue;
    const tag = t.trim().slice(0, 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Per-type semantic validation. Throws on invalid input.
 * - link: http(s) URL required.
 * - note: a non-empty title or body required; never has a URL.
 * - password: non-empty title and secret (body) required; site URL optional
 *   (validated when present).
 * @param {'link'|'note'|'password'} type
 * @param {{url?:string, title?:string, body?:string}} data
 */
function validateEntry(type, data) {
  const url = typeof data.url === 'string' ? data.url.trim() : '';
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  const body = typeof data.body === 'string' ? data.body : '';

  if (type === 'link') {
    if (!url) throw new Error('URL is required');
    assertAllowedUrl(url);
    return;
  }
  if (type === 'note') {
    if (!title && !body.trim()) throw new Error('Note needs a title or content');
    return;
  }
  // password
  if (!title) throw new Error('Title is required');
  if (!body) throw new Error('Secret is required');
  if (url) assertAllowedUrl(url);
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
 * Add a new entry (link, note or password) to the vault.
 * @param {Object} entryData - { type?, url?, title?, body?, username?, tags?,
 *   cipher?, expiresAt?, maxOpens?, unlockAt? }. type defaults to 'link'.
 * @returns {Promise<Object>} The full decrypted record (with numeric id)
 */
async function addEntry(entryData) {
  if (!session.isUnlocked()) {
    throw new Error('Vault is locked');
  }

  if (!entryData || typeof entryData !== 'object') {
    throw new Error('URL is required');
  }

  const type = normalizeType(entryData.type);
  validateEntry(type, entryData);

  const key = session.getSessionKey();
  if (!key) {
    throw new Error('Session key not available');
  }

  const url = typeof entryData.url === 'string' ? entryData.url.trim() : '';
  const title = typeof entryData.title === 'string' ? entryData.title : '';
  const body = typeof entryData.body === 'string' ? entryData.body : '';
  const tags = normalizeTags(entryData.tags);
  const username = typeof entryData.username === 'string' ? entryData.username.trim() : '';

  // Notes never carry a URL; passwords may carry an optional site URL.
  const storeUrl = type === 'note' ? '' : url;

  const encryptedUrl = storeUrl ? await encrypt(storeUrl, key) : null;
  const encryptedTitle = await encrypt(title, key);
  const encryptedBody = type !== 'link' && body ? await encrypt(body, key) : null;
  const encryptedUsername = type === 'password' && username
    ? await encrypt(username, key)
    : null;
  const encryptedTags = tags.length ? await encrypt(JSON.stringify(tags), key) : null;

  const id = await storage.addLink({
    type,
    encryptedUrl,
    encryptedTitle,
    encryptedBody,
    encryptedUsername,
    encryptedTags,
    cipher: type === 'link' ? normalizeCipher(entryData.cipher) : 'none',
    // Stamp the active slot so per-slot partition/sweep works without decrypting.
    slot: session.getActiveSlot() || 'real',
    // New policy fields default to null/0 when absent (back-compatible).
    expiresAt: entryData.expiresAt != null ? entryData.expiresAt : null,
    maxOpens: entryData.maxOpens != null ? entryData.maxOpens : null,
    openCount: 0,
    unlockAt: entryData.unlockAt != null ? entryData.unlockAt : null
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
 * Get all entries, or those matching a query (matched against decrypted
 * fields). A password's secret is NEVER matched, so typing in the search box
 * cannot confirm prefixes of a stored secret.
 * @param {string} [query] - Optional search query
 * @returns {Promise<Array>} Full decrypted records
 */
async function getEntries(query = null) {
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
      return results.filter((entry) => {
        if (entry.locked) {
          return false;
        }
        const url = (entry.url || '').toLowerCase();
        const title = (entry.title || '').toLowerCase();
        const tags = (entry.tags || []).join(' ').toLowerCase();
        const username = (entry.username || '').toLowerCase();
        // Note bodies are searchable; a password's secret never is.
        const body = entry.type === 'note' ? (entry.body || '').toLowerCase() : '';
        return (
          url.includes(q) ||
          title.includes(q) ||
          tags.includes(q) ||
          username.includes(q) ||
          body.includes(q)
        );
      });
    }
  }

  return results;
}

/**
 * Update an entry in the vault. The entry's type is immutable.
 * @param {number} id - Numeric entry id
 * @param {Object} updates - { url?, title?, body?, username?, tags?, cipher?,
 *   expiresAt?, maxOpens?, unlockAt? }
 * @returns {Promise<Object>} The full updated decrypted record
 */
async function updateEntry(id, updates) {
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
  const existing = await requireActiveSlotRecord(id);
  const type = normalizeType(existing.type);

  const encryptedUpdates = {};

  if (typeof updates.url === 'string') {
    const url = updates.url.trim();
    if (type === 'link') {
      // A link's URL is mandatory and must stay http(s).
      assertAllowedUrl(url);
      encryptedUpdates.encryptedUrl = await encrypt(url, key);
    } else if (type === 'password') {
      // A password's site URL is optional; empty clears it.
      if (url) assertAllowedUrl(url);
      encryptedUpdates.encryptedUrl = url ? await encrypt(url, key) : null;
    }
    // Notes never carry a URL: ignore.
  }

  if (typeof updates.title === 'string') {
    if (type === 'password' && !updates.title.trim()) {
      throw new Error('Title is required');
    }
    encryptedUpdates.encryptedTitle = await encrypt(updates.title, key);
  }

  if (typeof updates.body === 'string' && type !== 'link') {
    if (type === 'password' && !updates.body) {
      throw new Error('Secret is required');
    }
    encryptedUpdates.encryptedBody = updates.body ? await encrypt(updates.body, key) : null;
  }

  if (typeof updates.username === 'string' && type === 'password') {
    const username = updates.username.trim();
    encryptedUpdates.encryptedUsername = username ? await encrypt(username, key) : null;
  }

  if (typeof updates.cipher === 'string' && type === 'link') {
    encryptedUpdates.cipher = normalizeCipher(updates.cipher);
  }

  if (Array.isArray(updates.tags)) {
    const tags = normalizeTags(updates.tags);
    encryptedUpdates.encryptedTags = tags.length
      ? await encrypt(JSON.stringify(tags), key)
      : null;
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

  // Only links can be opened in a tab; notes/passwords are copy-only.
  if (normalizeType(record.type) !== 'link') {
    throw new Error('Not a link');
  }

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
      type: r.type,
      url: r.url,
      title: r.title,
      body: r.body,
      username: r.username,
      cipher: r.cipher,
      tags: r.tags,
      expiresAt: r.expiresAt,
      maxOpens: r.maxOpens,
      openCount: r.openCount,
      unlockAt: r.unlockAt
    });
  }

  const payload = { v: 2, exportedAt: Date.now(), count: links.length, links };
  const backup = await createBackup(payload, passphrase);
  session.recordActivity();
  return { backup, count: links.length };
}

/**
 * Import a CFB1 backup into the ACTIVE slot, re-encrypting every entry under
 * the current session key. Accepts payload v1 (legacy, links only) and v2
 * (multi-type). Invalid entries are skipped. Adds the entries (a restore/merge,
 * not a replace), so importing into a fresh vault restores it.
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
    if (!l || typeof l !== 'object') { skipped++; continue; }
    // v1 entries carry no type: they are links.
    const type = normalizeType(l.type);
    const entry = {
      url: typeof l.url === 'string' ? l.url : '',
      title: typeof l.title === 'string' ? l.title : '',
      body: typeof l.body === 'string' ? l.body : '',
      username: typeof l.username === 'string' ? l.username : ''
    };
    try {
      validateEntry(type, entry);
    } catch (_e) {
      skipped++;
      continue;
    }
    const tags = normalizeTags(l.tags);
    const storeUrl = type === 'note' ? '' : entry.url.trim();
    await storage.addLink({
      type,
      encryptedUrl: storeUrl ? await encrypt(storeUrl, key) : null,
      encryptedTitle: await encrypt(entry.title, key),
      encryptedBody: type !== 'link' && entry.body ? await encrypt(entry.body, key) : null,
      encryptedUsername: type === 'password' && entry.username.trim()
        ? await encrypt(entry.username.trim(), key)
        : null,
      encryptedTags: tags.length ? await encrypt(JSON.stringify(tags), key) : null,
      cipher: type === 'link' ? normalizeCipher(l.cipher) : 'none',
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
  addEntry,
  getEntries,
  updateEntry,
  deleteLink,
  openLink,
  setDecoyPassword,
  exportVault,
  importVault,
  getState,
  setAutoLockTimeout,
  // Legacy aliases (pre-v3 names) kept so existing callers/tests keep working.
  addEntry as addLink,
  getEntries as getLinks,
  updateEntry as updateLink
};
