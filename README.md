# Caja Fuerte - Secure Browser Extension

A secure, encrypted personal vault extension (Manifest V3) for **Chrome and Firefox**: **links, secure notes and passwords**, with session-based access control. Built with vanilla JavaScript and the Web Crypto API only - no third-party dependencies.

> **Global disclaimer (please read).** Caja Fuerte protects the **contents** of
> your links with AES-256-GCM and keeps everything on your own device. It is
> **not** a forensic-grade tool. The decoy password gives **plausible
> deniability of content, not a hidden volume** — it does not hide that a second
> dataset exists from disk analysis. Auto-expiring entries are an **app-enforced
> auto-tidy**, not guaranteed unrecoverable destruction. Scheduled reveal is a
> **display rule**, not a cryptographic seal. There is **no password recovery**.
> See the [Threat model](#threat-model--honest-claims) section for the full,
> honest description of each feature's limits.

## Features

- **Three entry types (v3)**: links, **secure notes** and **passwords** in one vault. Notes get a full-text body; passwords get a username, an optional site URL, a masked list row (the secret is never rendered in the list) and a built-in **password generator** (`crypto.getRandomValues`, 20 chars, mixed classes).
- **Real Encryption**: URLs, titles, note bodies, usernames, secrets and **tags** are encrypted with AES-256-GCM. The key is derived from your master password with PBKDF2 (SHA-256, 600,000 iterations). Only the entry `type` and the policy flags are plaintext (see threat model).
- **Encrypted tags + filters (v3)**: tag any entry; tags are stored encrypted and surface as filter chips (plus type filter chips: All / Links / Notes / Passwords). Search covers titles, URLs, usernames, tags and note bodies — **never a stored secret**.
- **Light/dark/auto theme (v3)**: a theme toggle in the overflow menu, following the OS by default; the preference is a non-sensitive setting in `chrome.storage.local`.
- **Password strength meter (v3)**: a local, dependency-free strength estimate when creating the master or decoy password. Informative only - nothing is sent anywhere.
- **Clipboard auto-clear (v3)**: copying a password or note shows "clipboard clears in 30 s" and the popup overwrites the clipboard after 30 seconds while it remains open (and on close via `beforeunload`). Limit: if the popup is closed before the timer fires, the browser gives the extension no way to clear the clipboard afterwards.
- **Decoy (duress) password**: A second password that opens a separate, innocuous set of bookmarks. Hand it over if you are forced to unlock; your real entries stay encrypted and out of sight. This is plausible deniability of *content* — see the threat model for limits.
- **Auto-expiring entries**: Give a link an expiry date and/or a maximum number of opens. Once it expires it is deleted on the next unlock.
- **Scheduled reveal**: Keep an entry hidden until a date you choose. Until then the row shows as "Locked until <date>" with no open/copy actions. This is a display rule, not a cryptographic seal.
- **Serverless encrypted sharing + QR**: Turn a single link into a self-contained encrypted code (and a scannable QR). The recipient needs the code AND a separate passphrase, sent through a different channel. Nothing passes through any server.
- **Encrypted backup (export/import)**: Export the whole vault to a self-contained file encrypted under a passphrase you choose (AES-256-GCM, the same audited CF1 envelope), and restore it on a fresh install or a new device. The backup never contains plaintext, so losing/uninstalling the extension no longer means losing your links.
- **7 languages**: English, Spanish, German, French, Portuguese (Brazil), Russian, Japanese — via `chrome.i18n` (works in both browsers).
- **Guided onboarding**: A short walkthrough on first run to create a master password, optionally set a decoy password, and learn the core features.
- **Session Management**: The session key lives in memory only. The vault locks on two triggers: (1) immediately when the popup closes or the MV3 service worker unloads (the key is never persisted), and (2) after a configurable period of inactivity while the popup is open (default: 5 minutes), enforced by the popup itself since an MV3 worker timer cannot be relied on.
- **Auto-lock on close**: The vault automatically locks when the popup closes or the service worker unloads, because the session key is never persisted.
- **Display-only Fun Ciphers**: An optional fun cipher visually obfuscates the URL text shown in the list. This is cosmetic only - it is NOT a security feature. AES-256-GCM is the real protection.
- **In-popup Keyboard Shortcuts**: Shortcuts that work while the popup is open (they are NOT global OS-level shortcuts).
- **Clipboard Integration**: Copy URLs directly to the clipboard.
- **Optional support links**: A "Support the project" entry in the overflow menu opens an external donation page (Ko-fi or PayPal) in a new tab. No payment is processed in the extension, it adds no permission, and the extension makes no network request itself.

## Project Structure

```
caja-fuerte/
├── manifest.json              # Chrome MV3 manifest (background.service_worker)
├── manifest.firefox.json      # Firefox MV3 manifest (background.scripts + gecko settings)
├── background/
│   └── service-worker.js      # Background service worker, message routing
├── vault/
│   ├── index.js               # Main orchestrator - coordinates crypto/storage/session, vault slots
│   ├── crypto.js              # The single AES-256-GCM + PBKDF2 crypto module
│   ├── storage.js             # IndexedDB wrapper for persistence (slot-aware, v2 schema)
│   ├── session.js             # Session state management with auto-lock (tracks active slot)
│   ├── share.js               # Serverless encrypted share tokens (CF1...) + passphrase
│   ├── backup.js              # Encrypted vault export/import (CFB1...) + passphrase
│   └── funCiphers.js          # Display-only cipher/obfuscation helpers (UI use)
├── ui/
│   ├── popup.html             # Extension popup UI markup
│   ├── popup.js               # All popup behavior (ES module)
│   ├── entryform.js           # Per-type add/edit form helpers + password generator
│   ├── strength.js            # Local password strength estimator + meter widget
│   ├── i18n.js                # t()/applyI18n() helpers over chrome.i18n
│   ├── onboarding.js          # First-run guided setup overlay
│   ├── shareui.js             # Share / import dialogs (token + QR)
│   ├── qrcode.js              # Vendored MIT QR encoder (ESM)
│   ├── vault.css              # Popup styles
│   └── icons/                 # lock-icon-16/32/48/128.png (and SVG sources)
├── _locales/                  # en, es, de, fr, pt_BR, ru, ja messages.json
├── store-assets/              # Store listing copy, privacy policy, promo/screenshot specs
└── README.md                  # This file
```

## Architecture

### Crypto Layer (`vault/crypto.js`)
- The ONLY place containing AES/PBKDF2 code.
- `deriveKey(password, salt)` requires a 32-byte salt; `generateSalt()` returns 32 bytes.
- PBKDF2 with SHA-256, 600,000 iterations, deriving an AES-256-GCM key.
- `encrypt()` returns the string `ivB64 + "." + ctB64 + "." + tagB64`; `decrypt()` parses that format.

### Storage Layer (`vault/storage.js`)
- IndexedDB wrapper for persistence.
- Object store `links`, keyPath `id`, `autoIncrement: true` (numeric ids).
- Each record: `{ id, encryptedUrl, encryptedTitle, cipher, tags, createdAt, updatedAt }`.

### Session Layer (`vault/session.js`)
- Session key held in memory only - never persisted.
- Configurable inactivity timeout (default 5 minutes). Because an MV3 service
  worker is torn down while idle, the inactivity lock is enforced by the popup
  while it is open (it reads `autoLockTimeout` from `getState` and calls `lock`
  after that idle period); the worker-side timer is a best-effort backup.
- Because the key is memory-only, the vault re-locks whenever the popup closes or the MV3 service worker unloads.

### Main Orchestrator (`vault/index.js`)
- Imports `deriveKey`, `encrypt`, `decrypt`, `generateSalt` from `./crypto.js` (contains no crypto of its own).
- On first init, generates a 32-byte salt stored base64 in `chrome.storage.local` under `vaultSalt`.
- Password verification uses a sentinel: the literal `caja-fuerte-ok` is encrypted with the derived key and stored base64 under `vaultCheck`. On later unlocks the key is derived and `vaultCheck` is trial-decrypted; a mismatch means the password is wrong.
- Always stores and returns PLAINTEXT url and title (AES is the protection); `cipher` is only a display hint.
- Provides the API: `initVault`, `unlockVault`, `lockVault`, `addLink`, `getLinks`, `updateLink`, `deleteLink`, `getState`.

### Display Ciphers (`vault/funCiphers.js`)
- A pure display/obfuscation helper used ONLY in the UI layer.
- The cipher field records which fun-cipher the UI should apply when rendering the URL text in the list. Open and copy always use the real plaintext url.

### UI Layer (`ui/popup.js`, `ui/popup.html`, `ui/vault.css`)
- `popup.html` loads exactly one script: `<script type="module" src="popup.js">`.
- `popup.js` consolidates all behavior (unlock/lock, list render, search, add/edit modal, context menu, keyboard shortcuts, clipboard, toasts) and imports `applyCipher` from `../vault/funCiphers.js`.
- The displayed URL text per row is `applyCipher(plaintextUrl, link.cipher)`; open and copy use the plaintext url.

### Background Service Worker (`background/service-worker.js`)
- Routes messages between the popup and the vault modules via `chrome.runtime.onMessage`.
- Action set: `getState`, `unlock`, `lock`, `getLinks`, `addLink`, `updateLink`, `deleteLink`.
- There is no `decodeLink` or `previewCipher` action - ciphers are display-only and handled in the UI.
- The same file runs as a Chrome MV3 **service worker** (`manifest.json`) and as a Firefox MV3 **module event page** (`manifest.firefox.json` -> `background.scripts` + `"type": "module"`). The code uses only the cross-browser `chrome.*` namespace (aliased in Firefox), `indexedDB`, and `crypto.subtle`.

## Cross-browser build & packaging

The runtime code is identical for both browsers; only the manifest differs. Run
`npm run build` (the `build.mjs` script) to mirror the source into both build
folders and regenerate both zips — it excludes dev-only files (`node_modules`,
tests, `store-assets`, the deprecated `ui/interaction.js`, and the `.svg` icon
sources). Two ready-to-load build folders and zips are produced:

| Target  | Build folder   | Zip                       | Background key            |
|---------|----------------|---------------------------|---------------------------|
| Chrome  | `dist/`        | `caja-fuerte.zip`         | `background.service_worker` |
| Firefox | `dist-firefox/`| `caja-fuerte-firefox.zip` | `background.scripts` (module) |

The Firefox build adds `browser_specific_settings.gecko` (extension id, `strict_min_version: 140.0`, and `data_collection_permissions: { required: ["none"] }` since the extension collects no data). It passes Mozilla's `web-ext lint` / `addons-linter` with **0 errors, 0 warnings**.

## Loading in Chrome

1. Open Chrome and navigate to `chrome://extensions/`.
2. Enable "Developer mode" (toggle in top right).
3. Click "Load unpacked".
4. Select the `dist/` directory (or the project root).
5. The extension icon will appear in your toolbar.

## Loading in Firefox

1. Open Firefox and navigate to `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on...".
3. Select `dist-firefox/manifest.json`.
4. The extension icon will appear in your toolbar.

For a real submission to AMO (addons.mozilla.org), upload `caja-fuerte-firefox.zip`. Requires Firefox 140+ (Firefox for Android 142+). You can re-validate the package with `npx web-ext lint --source-dir dist-firefox`.

## Keyboard Shortcuts

These shortcuts work only while the popup is open. They are handled by `popup.js` and are NOT global OS-level commands - the extension declares no `commands` key.

| Action          | Shortcut (Win/Linux) | Shortcut (macOS) |
|-----------------|----------------------|------------------|
| Add Link        | Ctrl+N               | Cmd+N            |
| Lock Vault      | Ctrl+L               | Cmd+L            |
| Focus Search    | Ctrl+F               | Cmd+F            |
| Navigate list   | Arrow keys / Home / End | Same          |
| Open selected   | Enter                | Enter            |
| Delete selected | Delete               | Delete           |
| Close / cancel  | Escape               | Escape           |

## The four v2 features in detail

### Decoy (duress) password

The vault has two independent slots, **real** and **decoy**, each with its own
random salt and its own derived key. The decoy slot is provisioned
**unconditionally at init** (seeded with 2–3 innocuous bookmarks) so the on-disk
shape is identical whether or not you ever use it.

On unlock, the entered password is trial-decrypted against the real slot first,
then the decoy slot; both derivations always run before a failure is reported,
so timing does not leak which slot matched. You set the decoy password from the
header overflow menu (**Decoy password**); it must differ from your real
password.

What this protects: coercion-to-OPEN and shoulder-surfing — you can hand over the
decoy password while your real entries stay encrypted and out of sight.
**Limit:** it is *plausible deniability of content, not a hidden volume*. It does
**not** hide from forensic disk analysis that a second dataset exists.

### Auto-expiring entries

Each entry can carry an optional **expiry date** and/or a **maximum number of
opens**. When you unlock, a policy sweep over the active slot hard-deletes any
record whose expiry has passed or whose open count has reached the limit, and
excludes it from the list. **Limit:** this is an app-enforced auto-tidy. Until
the next unlock+sweep the ciphertext still exists on disk — this is *auto-expiring
entries*, not guaranteed unrecoverable destruction.

### Scheduled reveal

An entry can be **locked until** a date you choose. Before that date the row
renders as "Locked until <date>" with a LOCKED badge and no open/copy actions,
and its URL/title are not decrypted for display. **Limit:** this is a *display
rule*, not a cryptographic seal. The entry is encrypted under the same master key
the whole time, so editable metadata or a clock change can bypass the gate — it
is *scheduled reveal*, not a cryptographically time-locked vault.

### Serverless encrypted sharing + QR

Sharing is independent of your vault master key. You generate a per-share
passphrase; the link is packed into a self-contained token
(`"CF1." + base64url(header || AES-256-GCM ciphertext)`), where a 56-byte header
(magic/version/KDF/cipher/iterations/salt/IV) is authenticated as AES-GCM
additional data. The token is shown as text (copyable) and as a QR code rendered
to a `<canvas>`. The recipient pastes the code and enters the passphrase to
decode. **Send the code and the passphrase through different channels.** Nothing
passes through any server — the token *is* the encrypted message.

## Internationalization (i18n)

- UI strings are localized via `chrome.i18n`, which works in both Chrome and
  Firefox.
- `manifest.json` and `manifest.firefox.json` both set `"default_locale": "en"`
  and use `"__MSG_extName__"` / `"__MSG_extDescription__"`.
- Locales shipped under `_locales/`: **en** (source of truth — defines every
  key), **es**, **de**, **fr**, **pt_BR** (underscore folder code), **ru**, **ja**.
- UI code reads strings through `t(key, englishFallback)` from `ui/i18n.js`, and
  `applyI18n(root)` localizes elements tagged with `data-i18n`,
  `data-i18n-title`, `data-i18n-placeholder`, and `data-i18n-aria`.

## Onboarding

On first run (when no master password exists yet), `ui/onboarding.js` shows a
short multi-step overlay: a welcome screen with the four feature blurbs; create
your master password (min 8 chars — this also creates the real slot); an optional
decoy password step (skippable); a quick tour of the core actions; and a finish
screen. All onboarding text is localized via `t()`.

## Threat model & honest claims

Caja Fuerte is explicit about what it does and does not protect, and the UI,
store listings, and this README all use the same honest wording.

- **What is encrypted:** URLs, titles, note bodies, usernames, password secrets
  and tags, with AES-256-GCM under a PBKDF2-derived key (SHA-256, 600,000
  iterations, 32-byte salt). The key is memory-only.
- **What is plaintext by design:** per-entry policy metadata — `slot`, `type`
  (link/note/password), `expiresAt`, `maxOpens`, `openCount`, `unlockAt` — is
  stored unencrypted so the app can partition, filter and sweep entries
  **without** decrypting them. This metadata contains no entry contents and is
  disclosed here deliberately. Note that `type` does reveal *how many* entries
  of each kind exist on disk, not what they contain.
- **Decoy password:** plausible deniability of *content*, not a hidden volume;
  does not defend against forensic disk analysis.
- **Auto-expiring entries:** app-enforced auto-tidy; ciphertext can persist until
  the next unlock+sweep; not guaranteed unrecoverable destruction.
- **Scheduled reveal:** a display rule, not a cryptographic seal; bypassable via
  metadata edits or clock changes.
- **No password recovery:** if you forget the master password, the data cannot be
  decrypted.
- **Not a disk-encryption replacement:** these features are app-level conveniences
  and do not replace full-disk encryption on your device.

Terms we deliberately avoid because they would overpromise: *untraceable*,
*undetectable*, *hidden volume*, *unrecoverable*, *military-grade*,
*"cryptographically time-locked"*.

## Security Notes

- The session key is held in memory only and is never persisted; closing the popup or an MV3 service-worker unload re-locks the vault.
- URLs and titles in IndexedDB are encrypted with AES-256-GCM.
- Key derivation uses PBKDF2 with SHA-256 and 600,000 iterations over a 32-byte salt.
- Password verification trial-decrypts an encrypted sentinel (`vaultCheck`); no password hash is stored.
- The vault locks on popup close / worker unload (memory-only key) and, while the popup is open, after a configurable inactivity period (default 5 minutes) enforced by the popup.
- Only `http(s)` URLs can be saved or opened; other schemes (e.g. `javascript:`, `data:`) are rejected on the add, update, import and open paths.
- The two slots (real/decoy) are isolated: every link operation is scoped to the active slot, so a decoy (duress) session cannot read, modify or delete the real slot's records.
- Serverless share passphrases are generated with ~100 bits of entropy (20 chars over a 32-symbol unambiguous alphabet), since a CF1 token can be brute-forced offline if intercepted.
- Encrypted backups (CFB1) are sealed under a user-chosen passphrase with the same AES-256-GCM + PBKDF2 (600k) envelope and contain no plaintext; choose a strong backup passphrase, as the file can be brute-forced offline if it leaks.
- The fun cipher is display-only obfuscation and provides no security.
- The popup renders entirely via DOM APIs / `textContent` (no `innerHTML`), so there is no markup-injection surface for stored URLs/titles.

## API Reference

### vault/index.js exports

```javascript
initVault()            // Initialize vault + storage; provisions the decoy slot
unlockVault(password)  // Unlock real OR decoy slot; returns the decrypted entries array
lockVault()            // Lock vault and clear the session key
addEntry({type,url?,title,body?,username?,tags?,cipher?,expiresAt?,maxOpens?,unlockAt?})
                       // Add a link/note/password; per-type validation; returns the record
getEntries(query)      // Sweep + get/search active-slot entries (locked entries as stubs;
                       // a password's secret is never matched by the query)
updateEntry(id, updates) // Update an entry (type is immutable); returns the updated record
deleteLink(id)         // Delete entry by numeric id
openLink(id)           // Links only: plaintext url; throws if time-locked; counts the open
getState()             // Get { isUnlocked, setupComplete, ... }
setDecoyPassword(currentRealPw, newDecoyPw)  // Set/replace the decoy password
setAutoLockTimeout(ms) // Configure the inactivity auto-lock timeout
// Legacy aliases kept for compatibility: addLink, getLinks, updateLink
```

### vault/share.js exports (serverless sharing)

```javascript
createShareToken(payload, passphrase)  // -> Promise<"CF1...">
parseShareToken(token, passphrase)     // -> Promise<payload>; throws on wrong passphrase/tamper
generatePassphrase()                   // -> human-friendly share passphrase
base64urlEncode(bytes) / base64urlDecode(str)
```

## Permissions

- `storage` - For IndexedDB and `chrome.storage.local` (salt + sentinel).
- `clipboardWrite` - For copying URLs to the clipboard from the focused popup.
- `activeTab` - Granted only when you click **Add current page**. It gives
  temporary, gesture-initiated access to the active tab's URL and title to
  pre-fill the add-link form. It grants no ongoing access, never reads page
  contents, and is never used to track browsing.

No host permissions are requested: copying uses `navigator.clipboard` in the
focused popup, opening links (and the optional donation links) uses
`chrome.tabs.create` (with a `window.open` fallback), and capturing the current
page uses the gesture-scoped `activeTab` permission - none of these needs a host
or `tabs` permission. The extension itself makes no network requests.

## Build & Submit

The runtime code is identical for both browsers; only the manifest differs. Two
build folders / zips are produced — `dist/` + `caja-fuerte.zip` for Chrome and
`dist-firefox/` + `caja-fuerte-firefox.zip` for Firefox.

Ready-to-paste store copy lives under `store-assets/`:

```
store-assets/
├── chrome/
│   ├── listing.md       # name, ≤132-char summary, full description, category,
│   │                    # single-purpose statement, per-permission justifications,
│   │                    # remote-code "no", data-collection "none"
│   └── promo-tiles.md   # 440×280 + 1400×560 specs and an HTML template
├── amo/
│   └── listing.md       # name, summary, description, tags, categories, license,
│                        # data_collection_permissions none note
├── privacy-policy.md    # short, real policy (local-only, encrypted, no transmission)
└── screenshots.md       # 5 scenes at 1280×800 with localizable captions
```

Publisher details are filled in: contact `joseignaciozavalarocha@gmail.com`,
publisher "José Ignacio Zavala Rocha (JIZR-DEV)", homepage
`https://github.com/JIZR-DEV`, and the Firefox add-on id `caja-fuerte@jizr-dev`.
The privacy policy is hosted at
<https://gist.github.com/JIZR-DEV/5bba2e6c23937833ecac3372de1ce829> and that URL
is used in both store listings.

### Chrome Web Store

1. Build the Chrome package and zip `dist/` into `caja-fuerte.zip`.
2. In the Developer Dashboard, create an item and upload `caja-fuerte.zip`.
3. Fill the **Store listing** from `store-assets/chrome/listing.md`: name,
   summary (≤132 chars), full description, category (**Productivity**), the
   store icon (128×128), screenshots (`store-assets/screenshots.md`), and the
   promo tiles (`store-assets/chrome/promo-tiles.md`).
4. Fill **Privacy practices**: paste the per-permission justifications for
   `storage` and `clipboardWrite`, declare **remote code: No**, and declare
   **no data collected / no data transmitted** with the three certifications.
   Add the **single-purpose** statement and the privacy-policy URL.
5. Submit for review.

### addons.mozilla.org (AMO)

1. Build the Firefox package: `caja-fuerte-firefox.zip`.
2. Re-validate before upload: `npx web-ext lint --source-dir dist-firefox`
   (expected **0 errors / 0 warnings / 0 notices**).
3. In the AMO Developer Hub, upload `caja-fuerte-firefox.zip`. The manifest's
   `data_collection_permissions: { required: ["none"] }` makes AMO show
   "no data collected" automatically.
4. Fill the listing from `store-assets/amo/listing.md`: name, summary,
   description, tags, categories (**Privacy & Security** / **Bookmarks**),
   license (**MIT** recommended), screenshots, and the privacy-policy URL.
5. Submit. Compatibility: Firefox desktop 140+, Firefox for Android 142+.

All store copy uses the honest claims from the threat model above; do not edit it
to add forbidden terms (untraceable, hidden volume, unrecoverable,
military-grade, "cryptographically time-locked").
