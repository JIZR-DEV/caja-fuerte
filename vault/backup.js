/**
 * Caja Fuerte - Encrypted Backup (export / import)
 *
 * Produces a self-contained, passphrase-encrypted backup of the active slot's
 * links so a user can move/restore their vault and never lose data on uninstall.
 * Independent of the vault master key: the backup is sealed under a passphrase
 * the user chooses at export time, so it can be restored on a fresh install.
 *
 * Reuses the AUDITED CF1 envelope pattern from share.js (deriveKey + a 56-byte
 * header authenticated as AES-GCM additionalData), with a distinct magic/prefix.
 *
 * Format (CFB1):
 *   "CFB1." + base64url( HEADER(56 bytes) || CIPHERTEXT_WITH_TAG )
 * HEADER layout matches share.js (MAGIC 'CFB1', VER, KDF, CIPHER, FLAGS,
 * ITER uint32 BE, SALT[32], IV[12]); the whole header is authenticated as AAD,
 * so tampering any byte makes decryption fail.
 */

import { deriveKey } from './crypto.js';
import { base64urlEncode, base64urlDecode } from './share.js';

const PREFIX = 'CFB1.';
const MAGIC = [0x43, 0x46, 0x42, 0x31]; // 'CFB1'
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

const BACKUP_ERROR = 'Incorrect passphrase or invalid backup file';

function buildHeader(salt, iv) {
  const header = new Uint8Array(HEADER_LENGTH);
  header.set(MAGIC, 0);
  header[4] = VER;
  header[5] = KDF;
  header[6] = CIPHER;
  header[7] = FLAGS;
  new DataView(header.buffer).setUint32(8, ITERATIONS, false); // big-endian
  header.set(salt, SALT_OFFSET);
  header.set(iv, IV_OFFSET);
  return header;
}

function validateHeader(header) {
  if (!header || header.length !== HEADER_LENGTH) throw new Error(BACKUP_ERROR);
  if (header[0] !== MAGIC[0] || header[1] !== MAGIC[1] ||
      header[2] !== MAGIC[2] || header[3] !== MAGIC[3]) throw new Error(BACKUP_ERROR);
  if (header[4] !== VER) throw new Error(BACKUP_ERROR);
  if (header[5] !== KDF) throw new Error(BACKUP_ERROR);
  if (header[6] !== CIPHER) throw new Error(BACKUP_ERROR);
}

/**
 * Seal a backup payload under a passphrase.
 * @param {Object} payload - { v:1, exportedAt, count, links:[...] }
 * @param {string} passphrase
 * @returns {Promise<string>} a "CFB1..." backup string
 */
export async function createBackup(payload, passphrase) {
  if (!payload || typeof payload !== 'object') throw new Error('Payload is required');
  if (!passphrase) throw new Error('Passphrase is required');

  const salt = new Uint8Array(SALT_LENGTH);
  crypto.getRandomValues(salt);
  const iv = new Uint8Array(IV_LENGTH);
  crypto.getRandomValues(iv);

  const header = buildHeader(salt, iv);
  const key = await deriveKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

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
 * Open and verify a backup string.
 * @param {string} text
 * @param {string} passphrase
 * @returns {Promise<Object>} the decrypted payload
 * @throws {Error} generic BACKUP_ERROR on any failure
 */
export async function parseBackup(text, passphrase) {
  try {
    if (typeof text !== 'string') throw new Error(BACKUP_ERROR);
    const trimmed = text.trim();
    if (!trimmed.startsWith(PREFIX)) throw new Error(BACKUP_ERROR);
    if (!passphrase) throw new Error(BACKUP_ERROR);

    let raw;
    try {
      raw = base64urlDecode(trimmed.slice(PREFIX.length));
    } catch (_e) {
      throw new Error(BACKUP_ERROR);
    }
    if (raw.length < HEADER_LENGTH) throw new Error(BACKUP_ERROR);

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
      throw new Error(BACKUP_ERROR);
    }

    let payload;
    try {
      payload = JSON.parse(new TextDecoder().decode(ptBuffer));
    } catch (_e) {
      throw new Error(BACKUP_ERROR);
    }

    // v1 = legacy links-only backups; v2 = multi-type (link/note/password).
    if (!payload || (payload.v !== 1 && payload.v !== 2) || !Array.isArray(payload.links)) {
      throw new Error(BACKUP_ERROR);
    }
    return payload;
  } catch (err) {
    if (err && err.message === BACKUP_ERROR) throw err;
    throw new Error(BACKUP_ERROR);
  }
}
