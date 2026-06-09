# Chrome Web Store listing — Caja Fuerte

Copy/paste source for the Chrome Web Store developer dashboard ("Store listing",
"Privacy practices" and "Permissions" sections). All wording uses the HONEST
claims from the contract (Section 2). Forbidden marketing terms (untraceable,
hidden volume, unrecoverable, military-grade, "cryptographically time-locked",
etc.) are deliberately NOT used.

Replace every `[PLACEHOLDER]` before publishing.

---

## Name (≤ 45 chars)

```
Caja Fuerte — Encrypted Personal Vault
```
(38 characters.)

## Summary / short description (≤ 132 chars)

```
Encrypted local vault for links, notes & passwords: decoy password, password generator, tags, and serverless encrypted sharing.
```
(128 characters — within the 132-char limit.)

## Category

Suggested primary category: **Productivity**
(Alternative if Productivity is crowded: **Workflow & Planning**.)

## Language

Default listing language: **English (en)**. The extension itself ships UI in 7
locales (en, es, de, fr, pt-BR, ru, ja) via `chrome.i18n`; you may add localized
store listings later from the same source strings.

## Full description

```
Caja Fuerte is an encrypted, local-only vault for your private links, secure
notes and passwords.

Every URL, title, note, username, password and tag is encrypted with
AES-256-GCM. The key is derived from your master password using PBKDF2
(SHA-256, 600,000 iterations). The key lives in memory only and is never
written to disk, so the vault re-locks automatically when the popup closes or
the browser unloads the extension.

NEW IN v3

• Three entry types — links, secure notes and passwords, with type filters.
• Built-in password generator and a local strength meter (nothing is sent
  anywhere).
• Encrypted tags with one-click filter chips.
• Light / dark / auto theme.
• Copying a password or note auto-clears the clipboard after 30 seconds while
  the popup stays open.

Nothing leaves your device. There is no account, no server, no sync, no
telemetry and no analytics. Your data is stored only in this browser profile
(chrome.storage.local and IndexedDB).

WHAT YOU CAN DO

• Decoy (duress) password — Set a second password that opens a separate,
  innocuous set of bookmarks. If you are ever forced to unlock, you can hand
  over the decoy password while your real entries stay encrypted and out of
  sight. This protects the CONTENTS of your real entries; it does not hide the
  fact that a second set of data exists from forensic disk analysis. It is
  plausible deniability of content, not a hidden volume.

• Auto-expiring entries — Give a link an expiry date or a maximum number of
  opens. Once it expires, the app deletes the record on the next unlock. This is
  an app-enforced auto-tidy, not a guarantee that data becomes impossible to
  recover.

• Scheduled reveal — Hide an entry until a date you choose. This is a display
  rule enforced by the app, not a cryptographic seal; the entry remains
  encrypted under your master key the whole time.

• Serverless encrypted sharing — Share a single link as a self-contained
  encrypted code (and a scannable QR). The recipient needs both the code and a
  separate passphrase, which you send through a different channel. Nothing
  passes through any server.

• Encrypted backup — Export your whole vault to a file encrypted under a
  passphrase you choose, and restore it on a fresh install or a new device. The
  backup never contains plaintext, so uninstalling no longer means losing your
  links.

• Display ciphers — Optional fun ciphers (Morse, Binary, Caesar, Atbash) change
  only how a URL LOOKS in the list. They are cosmetic; AES-256-GCM is the real
  protection.

• Auto-lock — Configurable inactivity timeout (default 5 minutes).

• 7 languages — English, Spanish, German, French, Portuguese (Brazil), Russian
  and Japanese.

• Guided onboarding — A short walkthrough helps you create your master password,
  optionally set a decoy password, and learn the core features.

HONEST SECURITY NOTES

There is no password recovery. If you forget your master password, the encrypted
data cannot be decrypted. The expiry and scheduled-reveal features are
convenience policies enforced by the app and are not a substitute for full-disk
encryption on your device.

PERMISSIONS

Caja Fuerte requests only "storage" (to keep your encrypted vault on this
device), "clipboardWrite" (to copy a URL when you click Copy), and "activeTab"
(only when you click "Add current page", to read the active tab's URL/title).
No host permissions, no access to your browsing history, no network access.
```

## Single-purpose statement

```
Caja Fuerte has a single purpose: to store and manage the user's private links
and bookmarks in a password-encrypted, local-only vault, and to let the user
optionally share an individual link as a self-contained encrypted code. All
features (decoy password, auto-expiring entries, scheduled reveal, encrypted
sharing) serve that single purpose of private link management on the user's own
device.
```

## Permission justifications (per-permission)

Paste each into the matching field in the dashboard "Privacy practices" tab.

### `storage`
```
The extension stores the user's encrypted link vault entirely on their own
device using chrome.storage.local (a 32-byte salt and an encrypted verification
sentinel) and IndexedDB (the AES-256-GCM-encrypted link records). No storage
leaves the device and chrome.storage.sync is never used.
```

### `clipboardWrite`
```
When the user clicks "Copy" on a link, the extension writes that single URL to
the clipboard via navigator.clipboard in the focused popup. The permission is
used only for that explicit, user-initiated copy action.
```

### `activeTab`
```
Used only when the user explicitly clicks "Add current page". It grants
temporary, gesture-initiated access to read the active tab's URL and title so
the extension can pre-fill the add-link form. It does not grant ongoing access,
does not read page contents, and is never used to track browsing.
```

### Host permissions
```
None requested. The extension makes no cross-origin or network requests.
Opening a link uses chrome.tabs.create with a window.open fallback, which needs
no host or tabs permission.
```

## Remote code

```
No. The extension executes no remote code. All JavaScript is bundled in the
package. The only vendored file is ui/qrcode.js (MIT). Manifest V3 CSP forbids
eval and remote scripts, and the extension makes no network requests.
```

## Data collection / data-usage disclosure

For the "Data collection" section, declare **no data collected and no data
transmitted**, and check the three compliance certifications:

```
Data collected: NONE.
Data transmitted off the device: NONE.

Caja Fuerte does not collect, use, sell, or transfer any user data. There is no
account, no server, no analytics, no telemetry and no remote logging. All vault
data (encrypted links, salt, settings) is stored locally in the user's own
browser profile via chrome.storage.local and IndexedDB, and never leaves the
device.

Certifications:
• I do not sell or transfer user data to third parties, outside of the approved
  use cases.
• I do not use or transfer user data for purposes that are unrelated to my
  item's single purpose.
• I do not use or transfer user data to determine creditworthiness or for
  lending purposes.
```

## Privacy policy URL

Host `store-assets/privacy-policy.md` (rendered) at a public URL and enter it in
the dashboard:

```
https://gist.github.com/JIZR-DEV/5bba2e6c23937833ecac3372de1ce829
```

## Support / contact

```
Support email / contact: joseignaciozavalarocha@gmail.com
Publisher: José Ignacio Zavala Rocha (JIZR-DEV)
Homepage (optional): https://github.com/JIZR-DEV
```

## Required graphic assets (see promo-tiles.md and screenshots.md)

- Store icon: 128×128 PNG (already shipped as ui/icons/lock-icon-128.png).
- At least one screenshot 1280×800 (up to 5) — see screenshots.md.
- Small promo tile 440×280 (recommended) — see promo-tiles.md.
- Marquee promo tile 1400×560 (optional) — see promo-tiles.md.
