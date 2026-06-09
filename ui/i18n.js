// ===================================
// CAJA FUERTE - i18n helper (ES module)
// Wraps chrome.i18n.getMessage with an English fallback and a small
// DOM-walker that localizes elements via data-i18n* attributes.
//
// Spanish (and every other locale) lives in _locales/<code>/messages.json;
// code only ever carries English fallbacks.
// ===================================

/**
 * Resolve a localized message by key, falling back to the provided English
 * string when the locale has no entry (or chrome.i18n is unavailable).
 * @param {string} key
 * @param {string} [fallback]
 * @returns {string}
 */
export function t(key, fallback) {
  let msg = '';
  try {
    if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getMessage) {
      msg = chrome.i18n.getMessage(key) || '';
    }
  } catch {
    msg = '';
  }
  return msg || fallback || key;
}

/**
 * Localize a DOM subtree in place. Walks the recognized data-i18n* attributes
 * and assigns the resolved string to the appropriate target (textContent,
 * title, placeholder, aria-label). The element's current value is used as the
 * English fallback so markup can ship readable defaults.
 * @param {ParentNode} [root=document]
 */
export function applyI18n(root = document) {
  const scope = root || document;

  const assign = (selector, attr, apply) => {
    const nodes = scope.querySelectorAll(selector);
    nodes.forEach((el) => {
      const key = el.getAttribute(attr);
      if (!key) return;
      apply(el, key);
    });
  };

  assign('[data-i18n]', 'data-i18n', (el, key) => {
    el.textContent = t(key, el.textContent);
  });
  assign('[data-i18n-title]', 'data-i18n-title', (el, key) => {
    el.title = t(key, el.title);
  });
  assign('[data-i18n-placeholder]', 'data-i18n-placeholder', (el, key) => {
    el.placeholder = t(key, el.placeholder);
  });
  assign('[data-i18n-aria]', 'data-i18n-aria', (el, key) => {
    el.setAttribute('aria-label', t(key, el.getAttribute('aria-label') || ''));
  });
}
