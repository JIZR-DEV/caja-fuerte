/**
 * Caja Fuerte - Share Module (serverless encrypted sharing)
 *
 * Independent of the vault master key. Each share has its own passphrase.
 * Reuses deriveKey() from ./crypto.js (PBKDF2 600000 / SHA-256 -> AES-256-GCM)
 * and calls crypto.subtle directly for the raw + AAD (additionalData) path.
 *
 * Token format (CF1):
 *   "CF1." + base64url( HEADER(56 bytes) || CIPHERTEXT_WITH_TAG )
 *
 * HEADER layout (big-endian where numeric):
 *   [0..4)   MAGIC  = ASCII 'CFS1'
 *   [4]      VER    = 0x01
 *   [5]      KDF    = 0x01 (PBKDF2-HMAC-SHA256)
 *   [6]      CIPHER = 0x01 (AES-256-GCM)
 *   [7]      FLAGS  = 0x00
 *   [8..12)  ITER   = uint32 BE (600000)
 *   [12..44) SALT   = 32 random bytes
 *   [44..56) IV     = 12 random bytes
 *
 * The 56-byte HEADER is passed as AES-GCM additionalData (authenticated, not
 * encrypted), so tampering with any header byte makes decryption fail.
 */

import { deriveKey } from './crypto.js';

// ---- Constants -------------------------------------------------------------

const PREFIX = 'CF1.';
const MAGIC = [0x43, 0x46, 0x53, 0x31]; // 'CFS1'
const VER = 0x01;
const KDF = 0x01; // PBKDF2-HMAC-SHA256
const CIPHER = 0x01; // AES-256-GCM
const FLAGS = 0x00;
const ITERATIONS = 600000;

const HEADER_LENGTH = 56;
const SALT_LENGTH = 32;
const IV_LENGTH = 12;
const SALT_OFFSET = 12;
const IV_OFFSET = 44;

const SHARE_ERROR = 'Incorrect passphrase or invalid code';

// ---- base64url helpers -----------------------------------------------------

/**
 * Encode a Uint8Array to a base64url string (no padding).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function base64urlEncode(bytes) {
  let binary = '';
  const len = bytes.length;
  // Chunked to avoid call-stack limits on large inputs.
  const CHUNK = 0x8000;
  for (let i = 0; i < len; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decode a base64url string back to a Uint8Array.
 * @param {string} str
 * @returns {Uint8Array}
 */
export function base64urlDecode(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  // Restore padding to a multiple of 4.
  const pad = b64.length % 4;
  if (pad === 2) b64 += '==';
  else if (pad === 3) b64 += '=';
  else if (pad === 1) throw new Error('Invalid base64url length');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// ---- Header (de)serialization ---------------------------------------------

/**
 * Build a 56-byte CF1 header.
 * @param {Uint8Array} salt - 32 bytes
 * @param {Uint8Array} iv - 12 bytes
 * @returns {Uint8Array}
 */
function buildHeader(salt, iv) {
  const header = new Uint8Array(HEADER_LENGTH);
  header.set(MAGIC, 0);
  header[4] = VER;
  header[5] = KDF;
  header[6] = CIPHER;
  header[7] = FLAGS;
  // ITER as uint32 BE at [8..12)
  const view = new DataView(header.buffer);
  view.setUint32(8, ITERATIONS, false); // big-endian
  header.set(salt, SALT_OFFSET);
  header.set(iv, IV_OFFSET);
  return header;
}

/**
 * Validate header fields. Throws SHARE_ERROR on any mismatch.
 * @param {Uint8Array} header
 */
function validateHeader(header) {
  if (!header || header.length !== HEADER_LENGTH) {
    throw new Error(SHARE_ERROR);
  }
  if (
    header[0] !== MAGIC[0] ||
    header[1] !== MAGIC[1] ||
    header[2] !== MAGIC[2] ||
    header[3] !== MAGIC[3]
  ) {
    throw new Error(SHARE_ERROR);
  }
  if (header[4] !== VER) throw new Error(SHARE_ERROR);
  if (header[5] !== KDF) throw new Error(SHARE_ERROR);
  if (header[6] !== CIPHER) throw new Error(SHARE_ERROR);
}

// ---- Public API ------------------------------------------------------------

/**
 * Create a CF1 share token from a payload encrypted under a passphrase.
 * @param {{v:number, url:string, title:string, cipher:string, tags?:string[], exp?:number}} payload
 * @param {string} passphrase
 * @returns {Promise<string>} token starting with "CF1."
 */
export async function createShareToken(payload, passphrase) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Payload is required');
  }
  if (!passphrase) {
    throw new Error('Passphrase is required');
  }

  const salt = new Uint8Array(SALT_LENGTH);
  crypto.getRandomValues(salt);
  const iv = new Uint8Array(IV_LENGTH);
  crypto.getRandomValues(iv);

  const header = buildHeader(salt, iv);

  // Derive AES-256-GCM key from the embedded salt (32 bytes, as crypto.js requires).
  const key = await deriveKey(passphrase, salt);

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  // crypto.subtle output already includes the 16-byte auth tag appended.
  const ctBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: header },
    key,
    plaintext
  );
  const ctWithTag = new Uint8Array(ctBuffer);

  const out = new Uint8Array(HEADER_LENGTH + ctWithTag.length);
  out.set(header, 0);
  out.set(ctWithTag, HEADER_LENGTH);

  return PREFIX + base64urlEncode(out);
}

/**
 * Parse and decrypt a CF1 share token.
 * @param {string} token
 * @param {string} passphrase
 * @returns {Promise<object>} the decrypted payload
 * @throws {Error} "Incorrect passphrase or invalid code" on any failure
 */
export async function parseShareToken(token, passphrase) {
  try {
    if (typeof token !== 'string' || !token.startsWith(PREFIX)) {
      throw new Error(SHARE_ERROR);
    }
    if (!passphrase) {
      throw new Error(SHARE_ERROR);
    }

    const body = token.slice(PREFIX.length);
    let raw;
    try {
      raw = base64urlDecode(body);
    } catch (_e) {
      throw new Error(SHARE_ERROR);
    }

    if (raw.length < HEADER_LENGTH) {
      throw new Error(SHARE_ERROR);
    }

    const header = raw.slice(0, HEADER_LENGTH);
    validateHeader(header);

    const salt = header.slice(SALT_OFFSET, SALT_OFFSET + SALT_LENGTH);
    const iv = header.slice(IV_OFFSET, IV_OFFSET + IV_LENGTH);
    const ctWithTag = raw.slice(HEADER_LENGTH);

    const key = await deriveKey(passphrase, salt);

    let ptBuffer;
    try {
      ptBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: header },
        key,
        ctWithTag
      );
    } catch (_e) {
      // Wrong passphrase OR tampered header (AAD mismatch) lands here.
      throw new Error(SHARE_ERROR);
    }

    let payload;
    try {
      payload = JSON.parse(new TextDecoder().decode(ptBuffer));
    } catch (_e) {
      throw new Error(SHARE_ERROR);
    }

    // Enforce payload version.
    if (!payload || payload.v !== 1) {
      throw new Error(SHARE_ERROR);
    }

    // Enforce optional expiry (epoch seconds).
    if (typeof payload.exp === 'number') {
      const nowSecs = Math.floor(Date.now() / 1000);
      if (nowSecs >= payload.exp) {
        throw new Error(SHARE_ERROR);
      }
    }

    return payload;
  } catch (err) {
    // Normalize every failure to the single contract error message.
    if (err && err.message === SHARE_ERROR) throw err;
    throw new Error(SHARE_ERROR);
  }
}

// ---- Passphrase generation -------------------------------------------------

// A CF1 token's passphrase is its SOLE secret, and the token (with its salt and
// PBKDF2 iteration count) can be brute-forced fully offline if intercepted, so
// the passphrase must carry real entropy. We generate a random code over a
// 32-symbol unambiguous alphabet (no l, o, 0, 1 to avoid transcription errors),
// which is exactly 5 bits per character.
const PASSPHRASE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 symbols = 5 bits/char
const PASSPHRASE_CHARS = 20;  // 20 chars x 5 bits = ~100 bits of entropy
const PASSPHRASE_GROUP = 5;   // group with hyphens for readability/dictation

/**
 * Pick an unbiased random integer in [0, max) using rejection sampling.
 * @param {number} max
 * @returns {number}
 */
function randomBelow(max) {
  // 32-bit unbiased rejection sampling.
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
 * Generate a high-entropy share passphrase (~100 bits) grouped for readability.
 * @returns {string} e.g. "k7mqp-3fwah-5tnrd-x9scb"
 */
export function generatePassphrase() {
  let out = '';
  for (let i = 0; i < PASSPHRASE_CHARS; i++) {
    if (i > 0 && i % PASSPHRASE_GROUP === 0) out += '-';
    out += PASSPHRASE_ALPHABET[randomBelow(PASSPHRASE_ALPHABET.length)];
  }
  return out;
}
