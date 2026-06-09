// ===================================
// CAJA FUERTE - Local password strength estimator (ES module)
//
// Heuristic, fully local, zero dependencies. Informative only - it never
// blocks: the vault's minimum stays 8 characters. Scores 0..4 like zxcvbn's
// scale but with a much simpler model: character-class entropy with penalties
// for repeats, sequences and a short embedded list of very common passwords.
// ===================================

import { t } from './i18n.js';

// Most common passwords (lowercased). Matching one (or one + trailing digits)
// pins the score to 0.
const COMMON = new Set([
  'password', 'contraseña', 'contrasena', 'qwerty', 'qwertyuiop', 'azerty',
  'abc123', 'letmein', 'welcome', 'monkey', 'dragon', 'master', 'shadow',
  'superman', 'batman', 'trustno1', 'iloveyou', 'sunshine', 'princess',
  'football', 'baseball', 'soccer', 'hottie', 'freedom', 'whatever',
  'admin', 'login', 'passw0rd', 'p@ssword', 'p@ssw0rd', 'secret', 'hello',
  '123456', '1234567', '12345678', '123456789', '1234567890', '111111',
  '000000', '654321', '666666', '121212', '123123', '112233', 'qazwsx',
  'asdfgh', 'asdfghjkl', 'zxcvbn', 'zxcvbnm', '1q2w3e4r', '1qaz2wsx'
]);

const SEQUENCES = [
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiopasdfghjklzxcvbnm',
  '0123456789'
];

/**
 * Count the longest run that follows a keyboard/alphabet/digit sequence
 * (forwards or backwards).
 * @param {string} lower
 * @returns {number}
 */
function longestSequenceRun(lower) {
  let longest = 0;
  for (const seq of SEQUENCES) {
    const rev = [...seq].reverse().join('');
    for (const s of [seq, rev]) {
      let run = 1;
      for (let i = 1; i < lower.length; i++) {
        const a = s.indexOf(lower[i - 1]);
        if (a !== -1 && s[a + 1] === lower[i]) {
          run += 1;
          longest = Math.max(longest, run);
        } else {
          run = 1;
        }
      }
    }
  }
  return longest;
}

/**
 * Estimate a password's strength.
 * @param {string} pw
 * @returns {{score: 0|1|2|3|4, label: string}}
 */
export function estimateStrength(pw) {
  if (!pw) return { score: 0, label: strengthLabel(0) };

  const lower = pw.toLowerCase();
  const stripped = lower.replace(/\d+$/, '');
  if (COMMON.has(lower) || COMMON.has(stripped)) {
    return { score: 0, label: strengthLabel(0) };
  }

  // Alphabet size from the character classes in use.
  let alphabet = 0;
  if (/[a-z]/.test(pw)) alphabet += 26;
  if (/[A-Z]/.test(pw)) alphabet += 26;
  if (/[0-9]/.test(pw)) alphabet += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) alphabet += 33;

  let bits = pw.length * Math.log2(alphabet || 1);

  // Penalty: repeated characters reduce effective length.
  const uniqueRatio = new Set(pw).size / pw.length;
  if (uniqueRatio < 0.5) bits *= 0.6;
  else if (uniqueRatio < 0.75) bits *= 0.85;

  // Penalty: long alphabet/keyboard/digit sequences.
  const seqRun = longestSequenceRun(lower);
  if (seqRun >= 5) bits *= 0.6;
  else if (seqRun >= 3) bits *= 0.85;

  let score;
  if (bits < 28) score = 0;       // instantly guessable
  else if (bits < 40) score = 1;  // weak
  else if (bits < 60) score = 2;  // fair
  else if (bits < 80) score = 3;  // strong
  else score = 4;                 // very strong

  return { score, label: strengthLabel(score) };
}

function strengthLabel(score) {
  const keys = ['strength0', 'strength1', 'strength2', 'strength3', 'strength4'];
  const fallbacks = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];
  return t(keys[score], fallbacks[score]);
}

/**
 * Attach a live 4-segment strength bar under a password input.
 * Idempotent per input (re-calling is a no-op).
 * @param {HTMLInputElement} input
 * @returns {HTMLElement} the meter element
 */
export function attachStrengthMeter(input) {
  if (!input || input._cfStrengthMeter) return input ? input._cfStrengthMeter : null;

  const meter = document.createElement('div');
  meter.className = 'strength-meter';
  meter.setAttribute('aria-live', 'polite');

  const bar = document.createElement('div');
  bar.className = 'strength-bar';
  for (let i = 0; i < 4; i++) {
    bar.appendChild(document.createElement('span'));
  }

  const label = document.createElement('span');
  label.className = 'strength-label';

  meter.append(bar, label);
  input.insertAdjacentElement('afterend', meter);
  input._cfStrengthMeter = meter;

  function update() {
    const { score, label: text } = estimateStrength(input.value);
    meter.dataset.score = String(score);
    label.textContent = input.value ? text : '';
  }

  input.addEventListener('input', update);
  update();
  return meter;
}
