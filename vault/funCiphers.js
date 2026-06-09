/**
 * FUN Ciphers Module for "Caja Fuerte" Browser Extension
 * Provides encoding/decoding utilities with various cipher algorithms
 */

/**
 * Morse Code Alphabet
 * Full A-Z, 0-9, punctuation support
 */
const MORSE_CODE = {
  // Letters A-Z
  'A': '.-',    'B': '-...',  'C': '-.-.',  'D': '-..',   'E': '.',
  'F': '..-.',  'G': '--.',   'H': '....',  'I': '..',    'J': '.---',
  'K': '-.-',   'L': '.-..',  'M': '--',    'N': '-.',    'O': '---',
  'P': '.--.',  'Q': '--.-',  'R': '.-.',   'S': '...',   'T': '-',
  'U': '..-',   'V': '...-',  'W': '.--',  'X': '-..-',  'Y': '-.--',
  'Z': '--..',
  // Numbers 0-9
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-',
  '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  // Punctuation
  '.': '.-.-.-', ',': '--..--', ' ': ' ',    // period, comma, space
};

/**
 * Reverse Morse Code map (for decryption)
 */
const REVERSE_MORSE = Object.fromEntries(
  Object.entries(MORSE_CODE).map(([key, value]) => [value, key])
);

/**
 * Morse Cipher Module
 */
const morseCipher = {
  /**
   * Encrypt text to Morse code
   * @param {string} text - Plain text to encrypt
   * @returns {string} Morse code representation
   */
  encrypt(text) {
    if (!text || text.length === 0) return '';

    return text.toUpperCase().split('').map(char => {
      if (char === ' ') return ' / ';
      const morse = MORSE_CODE[char];
      if (morse !== undefined) return morse;
      // Unknown character - return as-is or placeholder
      return '?';
    }).join(' ');
  },

  /**
   * Decrypt Morse code to plain text
   * @param {string} morseText - Morse code to decrypt
   * @returns {string} Original plain text
   */
  decrypt(morseText) {
    if (!morseText || morseText.length === 0) return '';

    return morseText.split(' / ').map(word => {
      if (!word || word.trim() === '') return ' ';
      const chars = word.trim().split(/\s+/);
      return chars.map(code => {
        const char = REVERSE_MORSE[code];
        return char !== undefined ? char : '?';
      }).join('');
    }).join(' ').replace(/\s+/g, ' ').trim();
  }
};

/**
 * Binary Cipher Module
 * Converts text to/from 8-bit binary representation
 */
const binaryCipher = {
  /**
   * Encrypt text to binary
   * @param {string} text - Plain text to encrypt
   * @returns {string} Binary representation (space-separated bytes)
   */
  encrypt(text) {
    if (!text || text.length === 0) return '';

    return text.split('').map(char => {
      const binary = char.charCodeAt(0).toString(2);
      // Pad to 8 bits
      return binary.padStart(8, '0');
    }).join(' ');
  },

  /**
   * Decrypt binary to plain text
   * @param {string} binaryText - Space-separated binary bytes
   * @returns {string} Original plain text
   */
  decrypt(binaryText) {
    if (!binaryText || binaryText.length === 0) return '';

    // Split by spaces and filter empty strings
    const bytes = binaryText.split(' ').filter(b => b.length > 0);
    return bytes.map(binary => {
      // Ensure binary string is 8 bits
      if (!/^[01]+$/.test(binary)) return '';
      const charCode = parseInt(binary, 2);
      return String.fromCharCode(charCode);
    }).join('');
  }
};

/**
 * Caesar Cipher Module
 * Shifts letters by a configurable offset
 */
const caesarCipher = {
  /**
   * Encrypt text using Caesar cipher
   * @param {string} text - Plain text to encrypt
   * @param {number} shift - Number of positions to shift (1-25, default 3)
   * @returns {string} Encrypted text
   */
  encrypt(text, shift = 3) {
    if (!text || text.length === 0) return '';
    if (typeof shift !== 'number') shift = 3;
    shift = ((shift % 26) + 26) % 26; // Normalize shift to 0-25

    return text.toUpperCase().split('').map(char => {
      // Check if it's an uppercase letter
      if (char >= 'A' && char <= 'Z') {
        const code = ((char.charCodeAt(0) - 65 + shift) % 26) + 65;
        return String.fromCharCode(code);
      }
      // Non-alphabetic characters pass through unchanged
      return char;
    }).join('');
  },

  /**
   * Decrypt text using Caesar cipher
   * @param {string} text - Encrypted text to decrypt
   * @param {number} shift - Number of positions to shift (1-25, default 3)
   * @returns {string} Decrypted plain text
   */
  decrypt(text, shift = 3) {
    if (!text || text.length === 0) return '';
    if (typeof shift !== 'number') shift = 3;
    // Reverse shift (negative)
    shift = ((-shift % 26) + 26) % 26;

    return text.toUpperCase().split('').map(char => {
      if (char >= 'A' && char <= 'Z') {
        const code = ((char.charCodeAt(0) - 65 + shift) % 26) + 65;
        return String.fromCharCode(code);
      }
      return char;
    }).join('');
  }
};

/**
 * Atbash Cipher Module
 * Fixed mirror substitution cipher (A↔Z, B↔Y, C↔X)
 */
const atbashCipher = {
  /**
   * Encrypt text using Atbash cipher
   * @param {string} text - Plain text to encrypt
   * @returns {string} Encrypted text
   */
  encrypt(text) {
    if (!text || text.length === 0) return '';

    return text.toUpperCase().split('').map(char => {
      if (char >= 'A' && char <= 'Z') {
        // Mirror position: A(65)→Z(90), B(66)→Y(89), etc.
        const code = 90 - (char.charCodeAt(0) - 65);
        return String.fromCharCode(code);
      }
      return char;
    }).join('');
  },

  /**
   * Decrypt text using Atbash cipher (same as encrypt for this cipher)
   * @param {string} text - Encrypted text to decrypt
   * @returns {string} Decrypted plain text
   */
  decrypt(text) {
    // Atbash is symmetric - same function
    return atbashCipher.encrypt(text);
  }
};

/**
 * No-Operation (None) Cipher Module
 * Returns text unchanged - used as default/pass-through
 */
const noneCipher = {
  /**
   * Encrypt (no operation)
   * @param {string} text - Plain text
   * @returns {string} Same text
   */
  encrypt(text) {
    return text || '';
  },

  /**
   * Decrypt (no operation)
   * @param {string} text - Plain text
   * @returns {string} Same text
   */
  decrypt(text) {
    return text || '';
  }
};

/**
 * Fun Ciphers Export Object
 */
export const funCiphers = {
  morse: morseCipher,
  binary: binaryCipher,
  caesar: caesarCipher,
  atbash: atbashCipher,
  none: noneCipher
};

/**
 * Get list of available cipher names
 * @returns {string[]} Array of cipher names
 */
export function getCipherList() {
  return ['morse', 'binary', 'caesar', 'atbash', 'none'];
}

/**
 * Apply a cipher to text (encryption)
 * @param {string} text - Text to encode
 * @param {string} cipherName - Name of cipher to apply
 * @param {Object} options - Cipher-specific options (e.g., { shift: 3 } for caesar)
 * @returns {string} Encoded text
 */
export function applyCipher(text, cipherName, options = {}) {
  const cipher = funCiphers[cipherName];
  if (!cipher) {
    console.warn(`Cipher "${cipherName}" not found, returning original text`);
    return text;
  }

  switch (cipherName) {
    case 'caesar':
      return cipher.encrypt(text, options.shift);
    case 'morse':
    case 'binary':
    case 'atbash':
    case 'none':
    default:
      return cipher.encrypt(text);
  }
}

/**
 * Remove a cipher from text (decryption)
 * @param {string} text - Text to decode
 * @param {string} cipherName - Name of cipher to remove
 * @param {Object} options - Cipher-specific options (e.g., { shift: 3 } for caesar)
 * @returns {string} Decoded text
 */
export function removeCipher(text, cipherName, options = {}) {
  const cipher = funCiphers[cipherName];
  if (!cipher) {
    console.warn(`Cipher "${cipherName}" not found, returning original text`);
    return text;
  }

  switch (cipherName) {
    case 'caesar':
      return cipher.decrypt(text, options.shift);
    case 'morse':
    case 'binary':
    case 'atbash':
    case 'none':
    default:
      return cipher.decrypt(text);
  }
}

/**
 * Encode raw data using specified cipher
 * @param {string} data - Raw data to encode
 * @param {string} cipherName - Name of cipher to use
 * @param {Object} cipherOptions - Options for the cipher
 * @returns {string} Encoded string
 */
export function encodeData(data, cipherName, cipherOptions = {}) {
  if (data === undefined || data === null) return '';
  return applyCipher(String(data), cipherName, cipherOptions);
}

/**
 * Decode encoded text back to raw data
 * @param {string} encodedText - Encoded text to decode
 * @param {string} cipherName - Name of cipher used
 * @param {Object} cipherOptions - Options for the cipher
 * @returns {string} Decoded raw string
 */
export function decodeData(encodedText, cipherName, cipherOptions = {}) {
  if (encodedText === undefined || encodedText === null) return '';
  return removeCipher(String(encodedText), cipherName, cipherOptions);
}
