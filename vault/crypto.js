/**
 * Caja Fuerte - Cryptographic Core
 * AES-256-GCM encryption with PBKDF2 key derivation
 */

// Constants
// 600,000 PBKDF2-HMAC-SHA256 iterations per the OWASP 2023 recommendation.
const PBKDF2_ITERATIONS = 600000;
const KEY_LENGTH = 256;
const SALT_LENGTH = 32;
const IV_LENGTH = 12; // 96 bits for AES-GCM
const TAG_LENGTH = 16; // 128 bits auth tag

// Custom error types
export class CryptoError extends Error {
  constructor(message, code = 'CRYPTO_ERROR') {
    super(message);
    this.name = 'CryptoError';
    this.code = code;
  }
}

export class KeyDerivationError extends CryptoError {
  constructor(message) {
    super(message, 'KEY_DERIVATION_ERROR');
    this.name = 'KeyDerivationError';
  }
}

export class EncryptionError extends CryptoError {
  constructor(message) {
    super(message, 'ENCRYPTION_ERROR');
    this.name = 'EncryptionError';
  }
}

export class DecryptionError extends CryptoError {
  constructor(message) {
    super(message, 'DECRYPTION_ERROR');
    this.name = 'DecryptionError';
  }
}

/**
 * Generate a random 32-byte salt for key derivation
 * @returns {Uint8Array} Random salt
 */
export function generateSalt() {
  try {
    const salt = new Uint8Array(SALT_LENGTH);
    crypto.getRandomValues(salt);
    return salt;
  } catch (error) {
    throw new CryptoError('Failed to generate salt', 'SALT_GENERATION_FAILED');
  }
}

/**
 * Derive a 256-bit AES key from password using PBKDF2
 * @param {string} password - Master password
 * @param {Uint8Array} salt - Salt from generateSalt()
 * @returns {Promise<CryptoKey>} Derived CryptoKey for AES-GCM
 */
export async function deriveKey(password, salt) {
  if (!password || password.length === 0) {
    throw new KeyDerivationError('Password is required');
  }

  if (!salt || salt.length !== SALT_LENGTH) {
    throw new KeyDerivationError('Invalid salt: must be 32 bytes');
  }

  try {
    // Import password as UTF-8 text
    const encoder = new TextEncoder();
    const passwordBuffer = encoder.encode(password);

    // Import as PBKDF2 key material
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      passwordBuffer,
      'PBKDF2',
      false,
      ['deriveBits', 'deriveKey']
    );

    // Derive AES-256-GCM key
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: KEY_LENGTH },
      false, // not extractable
      ['encrypt', 'decrypt']
    );

    return key;
  } catch (error) {
    if (error instanceof KeyDerivationError) throw error;
    throw new KeyDerivationError(`Key derivation failed: ${error.message}`);
  }
}

/**
 * Encrypt plaintext using AES-256-GCM
 * @param {string} plaintext - Data to encrypt
 * @param {CryptoKey} key - Derived CryptoKey
 * @returns {Promise<string>} Base64-encoded string containing IV + ciphertext + tag
 */
export async function encrypt(plaintext, key) {
  if (typeof plaintext !== 'string') {
    throw new EncryptionError('Plaintext must be a string');
  }

  if (!key) {
    throw new EncryptionError('Key is required');
  }

  try {
    // Generate random 96-bit IV
    const iv = new Uint8Array(IV_LENGTH);
    crypto.getRandomValues(iv);

    // Serialize data
    const encoder = new TextEncoder();
    const dataBuffer = encoder.encode(plaintext);

    // Encrypt with AES-GCM (includes auth tag automatically)
    const ciphertextBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      dataBuffer
    );

    // ciphertextBuffer includes the auth tag appended by AES-GCM
    const ciphertext = new Uint8Array(ciphertextBuffer);

    // Split ciphertext and tag (last 16 bytes = auth tag)
    const encryptedData = ciphertext.slice(0, -TAG_LENGTH);
    const tag = ciphertext.slice(-TAG_LENGTH);

    // Encode to base64 for storage
    const ivBase64 = uint8ArrayToBase64(iv);
    const ciphertextBase64 = uint8ArrayToBase64(encryptedData);
    const tagBase64 = uint8ArrayToBase64(tag);

    // Combine as iv.ciphertext.tag
    return `${ivBase64}.${ciphertextBase64}.${tagBase64}`;
  } catch (error) {
    if (error instanceof EncryptionError) throw error;
    throw new EncryptionError(`Encryption failed: ${error.message}`);
  }
}

/**
 * Decrypt base64-encoded data using AES-256-GCM
 * @param {string} encryptedBase64 - Base64 string from encrypt()
 * @param {CryptoKey} key - Derived CryptoKey
 * @returns {Promise<string>} Decrypted plaintext
 */
export async function decrypt(encryptedBase64, key) {
  if (!encryptedBase64) {
    throw new DecryptionError('Encrypted data is required');
  }

  if (!key) {
    throw new DecryptionError('Key is required');
  }

  try {
    // Parse the combined base64 string
    const parts = encryptedBase64.split('.');
    if (parts.length !== 3) {
      throw new DecryptionError('Invalid encrypted data format');
    }

    const iv = base64ToUint8Array(parts[0]);
    const ciphertext = base64ToUint8Array(parts[1]);
    const tag = base64ToUint8Array(parts[2]);

    if (iv.length !== IV_LENGTH) {
      throw new DecryptionError(`Invalid IV length: expected ${IV_LENGTH}, got ${iv.length}`);
    }

    if (tag.length !== TAG_LENGTH) {
      throw new DecryptionError(`Invalid tag length: expected ${TAG_LENGTH}, got ${tag.length}`);
    }

    // Reconstruct ciphertext with tag appended
    const combined = new Uint8Array(ciphertext.length + tag.length);
    combined.set(ciphertext);
    combined.set(tag, ciphertext.length);

    // Decrypt
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv },
      key,
      combined
    );

    // Decode and parse JSON
    const decoder = new TextDecoder();
    const plaintext = decoder.decode(decryptedBuffer);

    return plaintext;
  } catch (error) {
    if (error instanceof DecryptionError) throw error;
    if (error.name === 'OperationError') {
      throw new DecryptionError('Decryption failed: invalid key or corrupted data');
    }
    throw new DecryptionError(`Decryption failed: ${error.message}`);
  }
}

// NOTE: Password verification is performed via a sentinel (trial-decrypt of a
// known plaintext with the derived AES-GCM key) in vault/index.js. No password
// hashing routine is exported from this module.

// Utility functions

/**
 * Convert Uint8Array to Base64 string
 * @param {Uint8Array} array
 * @returns {string}
 */
function uint8ArrayToBase64(array) {
  // Chunked to avoid a RangeError ("Maximum call stack size exceeded") when
  // spreading a large byte array as function arguments.
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < array.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, array.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/**
 * Convert Base64 string to Uint8Array
 * @param {string} base64
 * @returns {Uint8Array}
 */
function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Test function - encrypts and decrypts "hello world"
 * Verifies the cryptographic core works correctly
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function runTestVector() {
  const testPassword = 'test_password_123';
  const testPlaintext = 'hello world';

  try {
    // Generate salt
    const salt = generateSalt();

    // Derive key
    const key = await deriveKey(testPassword, salt);

    // Encrypt
    const encrypted = await encrypt(testPlaintext, key);

    // Verify format
    const parts = encrypted.split('.');
    if (parts.length !== 3) {
      return { success: false, message: 'Invalid encrypted format' };
    }

    // Decrypt
    const decrypted = await decrypt(encrypted, key);

    // Verify
    if (decrypted !== testPlaintext) {
      return { success: false, message: 'Decrypted text does not match original' };
    }

    // Verify different ciphertext each time (random IV)
    const encrypted2 = await encrypt(testPlaintext, key);
    if (encrypted === encrypted2) {
      return { success: false, message: 'Encryption not using random IV' };
    }

    return { success: true, message: 'Test vector passed: encrypt/decrypt verified' };
  } catch (error) {
    return { success: false, message: `Test failed: ${error.message}` };
  }
}

// Run test if executed directly
if (typeof window !== 'undefined' && window.location?.pathname?.includes('crypto.js')) {
  runTestVector().then(result => console.log('Crypto test:', result.message, 'Success:', result.success));
}