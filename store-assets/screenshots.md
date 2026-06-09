# Store screenshots — Caja Fuerte

Capture **5 screenshots at 1280×800 px** (the Chrome Web Store screenshot size;
AMO accepts the same images, keeping both stores in sync).

Capture tips:
- Use the project's Playwright harness or a real browser at a 1280×800 viewport.
  Place the extension popup on a clean, dark backdrop and add the caption as an
  overlay band (top or bottom ~120 px) so the caption is part of the image.
- Use realistic but non-sensitive sample links (e.g. wikipedia.org,
  openstreetmap.org, news.ycombinator.com — the same innocuous set the decoy
  slot seeds).
- Captions are LOCALIZABLE: the English caption text below maps to existing i18n
  keys / feature wording. When you publish localized store listings, translate
  the caption using the same source strings the UI already ships (en, es, de,
  fr, pt-BR, ru, ja).
- Do NOT use forbidden terms (untraceable, hidden volume, unrecoverable,
  military-grade, "cryptographically time-locked"). The captions below are the
  approved, honest wording.

---

## Scene 1 — The vault, unlocked

- **What to show:** The main popup unlocked, list of a few links with the
  hover action buttons (Open / Copy / Share) visible on one row, the search box,
  and the lock button in the header.
- **Caption (en):** "Your private links, encrypted on your device."
- **i18n basis:** `appName`, `searchPlaceholder`, `actOpen` / `actCopy` /
  `actShare`, `lockButtonTitle`.

## Scene 2 — Decoy (duress) password

- **What to show:** The "Decoy (duress) password" dialog with the current/new/
  confirm fields and the honest limitation note visible.
- **Caption (en):** "A second password reveals an innocuous set — your real
  entries stay encrypted."
- **i18n basis:** `decoyTitle`, `decoyHint`, `decoyLimit`.
- **Honest-wording reminder:** plausible deniability of content, NOT a hidden
  volume; does not defend against forensic disk analysis.

## Scene 3 — Auto-expiring & scheduled-reveal entry

- **What to show:** The add/edit form with the optional "Expires on", "Max opens"
  and "Locked until" fields filled in; in the background list, one row rendered
  as a "Locked until <date>" stub with the LOCKED badge.
- **Caption (en):** "Auto-expiring links and scheduled reveal — set a date or a
  limit."
- **i18n basis:** `labelExpiry`, `labelMaxOpens`, `labelUnlockAt`,
  `badgeLocked`, `lockedUntil`.

## Scene 4 — Serverless encrypted sharing + QR

- **What to show:** The share dialog with a generated passphrase, the "CF1…"
  share code, the QR canvas, and the hint to send code and passphrase through
  different channels.
- **Caption (en):** "Share a link encrypted — code plus QR, with no server."
- **i18n basis:** `shareTitle`, `sharePassphraseLabel`, `shareTokenLabel`,
  `shareDownloadQr`, `shareHint`.

## Scene 5 — Onboarding & 7 languages

- **What to show:** The welcome step of onboarding with the four feature blurbs,
  and a small inset or second frame showing the UI in another locale (e.g.
  Spanish or Japanese) to convey localization.
- **Caption (en):** "Guided setup, auto-lock, and 7 languages."
- **i18n basis:** `obWelcomeTitle`, `obWelcomeBody`, `obFeatureDecoy`,
  `obFeatureExpire`, `obFeatureShare`, `obFeatureLock`.

---

## Optional render helper (Playwright)

You can drive the loaded extension with the existing dev Playwright and clip the
popup to 1280×800. Save each frame as `store-assets/screenshot-1.png` …
`screenshot-5.png`. Add the caption band either in the page (an overlay div) or
in post-processing. Keep the same 1280×800 frame for every scene so the gallery
looks consistent across both stores.
