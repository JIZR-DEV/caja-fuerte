# Changes

Summary of the fixes made to the files owned in this refactor pass.

---

# v3.0.1 — Hardening & flow fixes

## Bug fixes

- **Service-worker init race.** Message handlers now await `initVault()`
  (`ensureInitialized()` gate with retry-on-failure). On an MV3 cold start the
  first popup message could previously observe a half-initialized vault:
  `getState` answered `setupComplete:false` for an EXISTING vault (re-running
  onboarding) and `unlock` failed with "Vault not initialized".
- **Editing a time-locked entry no longer destroys it.** The edit modal opens
  empty for a locked stub; saving used to overwrite title/body/tags with the
  empty form (notes lost their content silently). Content fields are now
  disabled for locked stubs and only the policy fields (expiry / max opens /
  unlock date) are sent. `lockedStub` now includes `expiresAt`/`maxOpens`
  (plaintext policy metadata already on disk) so the form prefills correctly
  instead of wiping them. New e2e section `[4b] LOCKEDIT` covers this.
- **Clipboard hygiene fix.** Closing the popup no longer wipes the user's
  clipboard unconditionally — it is cleared only when the extension itself put
  something there that is still pending its 30 s auto-clear.
- **Share-import flow.** "Add to vault" in the import dialog now waits for the
  worker's response: failures (auto-locked vault, invalid entry) keep the
  dialog open with a visible error, and success refreshes the popup list
  (`onAdded` hook) and shows a toast.
- **Expiry semantics + validation.** "Expires on <day>" now means the entry
  is valid THROUGH that day (end-of-day timestamp instead of 00:00). Past
  expiry dates are rejected on save instead of silently hard-deleting the
  entry on the next sweep.
- **Cipher whitelist.** `cipher` is normalized against
  `none|caesar|morse|binary|atbash` in `addEntry`/`updateEntry`/`importVault`;
  arbitrary caller-supplied strings are no longer persisted to disk.
- **Messaging robustness.** All popup `sendMessage` calls go through a wrapper
  that checks `chrome.runtime.lastError` (no more unchecked-error console noise;
  a restarting worker degrades to the generic error path).
- **Context menu positioning** uses `clientX/clientY` (the menu is
  `position:fixed`; `pageX/Y` drifted in the scrolled tab view).
- **Error toasts** no longer fall back to success copy ("Entry updated" shown
  as an error); new `errActionFailed` key. Copying a username announces the
  auto-clear instead of "URL copied". Reveal-toggle state resets when the
  modal reopens.
- **i18n:** +3 keys (`errActionFailed`, `errExpiryPast`, `editLockedHint`) in
  all 7 locales (169 keys, in parity).

---

# v3.0.0 — Multi-type vault (links, notes, passwords)

Spec: `docs/superpowers/specs/2026-06-09-v3-multi-type-vault-design.md`.

## New features

- **Three entry types.** IndexedDB schema v2 → v3 (cursor migration stamps
  legacy records `type:'link'`). New encrypted fields `encryptedBody` (note
  content / password secret), `encryptedUsername` and `encryptedTags` (tags
  moved from a never-used plaintext array to one encrypted JSON array). `type`
  stays plaintext by design — disclosed in the threat model — so the UI can
  filter/count without decrypting.
- **Generalized vault API.** `addEntry`/`updateEntry`/`getEntries` with
  per-type validation (`validateEntry`): links require an http(s) URL; notes a
  title or body; passwords a title + secret (site URL optional, validated).
  `openLink` refuses non-links. The pre-v3 names (`addLink`/`updateLink`/
  `getLinks`) remain as aliases in `vault/index.js` and the service-worker
  action set, so nothing breaks.
- **UI**: type selector (segmented) in the add/edit modal with per-type
  fields; reveal/hide secret; **password generator** (rejection-sampled
  `crypto.getRandomValues`, guaranteed class coverage, Fisher–Yates shuffle);
  type filter chips (All/Links/Notes/Passwords); **tag filter chips** derived
  from decrypted entries; per-type list rows (note shows its first body line;
  password shows `username · ••••••••`, never the secret); per-type row/context
  actions (copy username / copy password / copy note).
- **Search** covers title, URL, username, tags and note bodies; a password's
  secret is deliberately never matched (typing in the search box cannot confirm
  secret prefixes).
- **Clipboard auto-clear** messaging: copying a secret announces the 30 s
  auto-clear (timer + `beforeunload` clear already existed for URLs and now
  covers all copies).
- **Theme light/dark/auto**: dual palette via `html[data-theme]` +
  `prefers-color-scheme`, menu item cycling auto → light → dark, persisted as
  `themePref` (non-sensitive) in `chrome.storage.local`.
- **Password strength meter** (`ui/strength.js`): local entropy heuristic with
  penalties for sequences/repeats and an embedded common-password list; shown
  in onboarding and the decoy dialog; informative only.
- **Backup payload v2** (`type/body/username/tags` per entry); `importVault`
  still accepts v1 backups (entries become links) and re-validates per type.
  **Share tokens** carry `type` (+ body/username); old tokens decode as links;
  a shared password previews masked.
- **i18n**: 32 new keys, all 7 locales at 166 keys in parity.

## Verification

- Chrome E2E (Playwright, packaged `dist/`): **51/51**, including 17 new v3
  assertions (note row, generator output classes, mask in list, secret-copy
  auto-clear toast, type filters, tag chips, body search, secret never
  searchable, theme cycle with computed light palette, onboarding strength
  meter, cleanup) — 0 runtime errors.
- Security suite 11/11, backup suite 8/8 (unchanged, still green).
- `web-ext lint` on `dist-firefox`: **0 errors / 0 warnings / 0 notices**.
- Firefox functional E2E could not launch in this session (geckodriver
  navigation timeout — environment issue; Firefox 151.0.3 + geckodriver 0.37
  present). The runtime code is shared with Chrome and the v2.2 Firefox run
  was green; re-run `node test-e2e-firefox.mjs` before an AMO submission.
- Version bumped to **3.0.0** in both manifests.

## New feature: encrypted backup (export / import)

Closes the most-felt gap in the encrypted-bookmark niche (data loss on
uninstall). A new `vault/backup.js` seals the active slot's links into a
self-contained, passphrase-encrypted file using the same audited CF1 envelope
(AES-256-GCM + PBKDF2 600k + a header authenticated as AAD), under the magic
`CFB1`. `vault/index.js` adds `exportVault`/`importVault`; the service worker
exposes `exportVault`/`importVault` actions; `ui/popup.js` + `ui/popup.html`
add two overflow-menu items and dialogs (export downloads a `.cfb` file; restore
reads a file + passphrase and merges the links into the active slot, re-encrypted
under the current master key). The backup is independent of the master key, so it
restores on a fresh install or new device. URLs are re-validated against the
http(s) allowlist on import. 15 i18n keys added across all 7 locales.

Verified by `test-backup.mjs` (`npm run test:backup`, 8 checks): export
downloads a `CFB1` file that leaks no plaintext, mismatched/wrong passphrases are
rejected, and a backup made under one master password restores and decrypts
correctly under a DIFFERENT master password in a fresh profile (simulated
reinstall). All other suites stay green; `web-ext lint` 0/0/0.

## PBKDF2 hardening: 100k -> 600k iterations

Raised PBKDF2-HMAC-SHA256 from 100,000 to **600,000** iterations (OWASP 2023
recommendation), matching/exceeding the strongest competitor in the niche.
Updated `vault/crypto.js` (`PBKDF2_ITERATIONS`) and the CF1 share header
(`vault/share.js` `ITERATIONS`, now reflected in the token header), plus every
docs reference (README, privacy-policy, AMO/Chrome listings). Verified end to
end: full E2E (31) and security E2E (11) green at the new cost.

## Vault-core security audit fixes

Findings from an adversarial multi-agent audit of `vault/` were resolved:

- **Slot isolation (high/medium)** — `openLink`/`updateLink`/`deleteLink` in
  `vault/index.js` now resolve the record through a new `requireActiveSlotRecord`
  guard and reject any id whose `record.slot` differs from the active session
  slot (returning the same generic `Link not found` as a missing id). Closes an
  IDOR-class hole where a decoy (duress) session could delete/mutate/destroy
  real-slot records by guessing sequential ids — and specifically stops
  `openLink`'s pre-decrypt expiry/maxOpens sweep from hard-deleting another
  slot's record.
- **Share passphrase entropy (high)** — `generatePassphrase` in `vault/share.js`
  replaced the 24-word × 4 list (~18 bits) with a 20-char code over a 32-symbol
  unambiguous alphabet (~100 bits), since an intercepted CF1 token can be
  brute-forced fully offline.
- **URL scheme allowlist (low)** — only `http(s)` URLs may be stored or opened.
  Enforced in `vault/index.js` (`assertAllowedUrl` on `addLink`/`updateLink`) and
  at every UI navigation point (`ui/popup.js` `handleSaveLink`/`openLink`,
  `ui/shareui.js` import open/add), mirroring the existing decoy-link check.
- **Auto-lock honesty (low)** — the inactivity lock is now actually enforced by
  the popup while it is open (`ui/popup.js` idle watcher reading `autoLockTimeout`
  from `getState`), since an MV3 worker `setTimeout` cannot be relied on.
  `setAutoLockTimeout` is now reachable via the message router, and the README
  Security Notes describe the real locking model.
- **Hardening (low/info)** — `background/service-worker.js` rejects non-object
  messages and foreign senders; `vault/crypto.js` `uint8ArrayToBase64` is chunked
  to avoid a latent `RangeError`; `vault/session.js` `lock(reason)` now reports
  `'timeout'` vs `'manual'` accurately.

Regression coverage: `test-security-fixes.mjs` (`npm run test:security`) proves
slot isolation, scheme rejection, data integrity after a hostile decoy session,
passphrase entropy, and the inactivity auto-lock. The full `test-e2e.mjs` suite
(31 checks) and `test-donate.mjs` (13) remain green; `web-ext lint` stays at
0/0/0.

## Publish-readiness pass + donations module

- **Donations module**: added a "Support the project" item to the header overflow
  menu that opens a small dialog with two external link-out buttons — Ko-fi
  (`https://ko-fi.com/jizr_dev`) and PayPal (`https://www.paypal.com/paypalme/JIZRxxx`).
  No in-extension payment processing, no new permission, and no network request
  from the extension itself (the buttons just `chrome.tabs.create` an external
  page). Wired in `ui/popup.html`, `ui/popup.js` (`openDonateModal`/`openExternal`,
  Escape + `anyModalOpen` handling) and styled in `ui/vault.css`. New i18n keys
  `menuDonate`, `donateTitle`, `donateBody`, `donateKofi`, `donatePaypal` added to
  all 7 locales.
- **activeTab consistency**: `README.md` and `store-assets/privacy-policy.md` now
  declare and justify the `activeTab` permission (used only on "Add current page"),
  matching the manifest and the Chrome listing so store review does not flag a
  mismatch.
- **LICENSE**: added an MIT `LICENSE` file, including the third-party attribution
  for the vendored `ui/qrcode.js` (qrcode-generator, © 2009 Kazuhiko Arase, MIT).
- **Build script**: added `build.mjs` (`npm run build`) that mirrors the source
  into `dist/` (Chrome) and `dist-firefox/` (Firefox, manifest renamed) and
  regenerates `caja-fuerte.zip` / `caja-fuerte-firefox.zip`, excluding dev-only
  files (`node_modules`, tests, `store-assets`, the deprecated `ui/interaction.js`,
  and the `.svg` icon sources). Firefox package re-validated: `web-ext lint` ->
  0 errors / 0 warnings / 0 notices.

## manifest.json (clause 9)

- Replaced the invalid `"clipboard"` permission with the valid MV3 `"clipboardWrite"`. Clipboard writes happen via `navigator.clipboard` in the focused popup, so only `clipboardWrite` is needed.
- Removed `host_permissions: ["<all_urls>"]`. No code performs cross-origin requests or host access; opening links uses `window.open`, so the broad grant is unnecessary and was triggering extra Web Store scrutiny.
- Did not add a `commands` key - no global OS shortcuts are implemented.
- Kept `permissions: ["storage", "clipboardWrite"]`, `action.default_popup` (`ui/popup.html`), `background.service_worker` as a module, the `action.default_icon` block, and the `icons` block. `version` stays `1.0.0`.

## README.md (clause 10)

- Documented keyboard shortcuts as in-popup-only (handled by `popup.js`), removing the false claims of global OS commands and a `commands` permission.
- Corrected the Permissions section to list only `storage` and `clipboardWrite`, and noted that no host permissions are requested.
- Clarified that the fun cipher is display-only obfuscation while AES-256-GCM + PBKDF2 (100k iterations, SHA-256, 32-byte salt) is the real encryption.
- Documented that the vault auto-locks when the popup closes or the service worker unloads, because the session key is memory-only.
- Removed `<all_urls>` claims and the fabricated service-worker "command shortcuts" list.
- Fixed the Project Structure section to reflect the real tree, including `vault/crypto.js`, `vault/funCiphers.js`, the `ui/` files (`popup.html`, `popup.js`, `vault.css`, `icons/`), and `background/`.
- Updated the Architecture and API sections to match the contract: single crypto module, sentinel-based password verification (`vaultCheck`), numeric ids, plaintext url/title with AES protection, and the exact `vault/index.js` exported API.

## New files

- Added `.gitignore` ignoring `node_modules/`, `*.zip`, `dist/`, and `.test-profile/`.
- Added this `CHANGES.md`.

## Verification & packaging pass

- **End-to-end tests (`test-e2e.mjs`)**: Playwright loads the packaged `dist/` into a real Chromium as an unpacked MV3 extension and drives the full flow (unlock -> add -> cipher display -> search -> context menu -> lock -> wrong password -> re-unlock/persistence) plus a runtime page/service-worker error sink. **26/26 assertions pass, 0 runtime errors.**
- **Bug fix**: `openLink` used `window.open(url, '_self')`, which navigated the popup itself instead of opening a tab. Now uses `chrome.tabs.create({ url, active: !background })` with a `window.open` fallback.
- **UX**: the wrong-password error is localized to `Contrasena incorrecta` instead of surfacing the backend's English `Incorrect password`.

## Firefox support

- Added `manifest.firefox.json`: Firefox MV3 manifest using `background.scripts` + `"type": "module"` (Firefox event page) instead of `service_worker`, plus `browser_specific_settings.gecko` (`id`, `strict_min_version: 140.0`, `data_collection_permissions: { required: ["none"] }`) and `gecko_android.strict_min_version: 142.0`.
- The runtime code is unchanged and shared between both browsers (`chrome.*` namespace, `indexedDB`, `crypto.subtle`).
- Builds `dist-firefox/` and `caja-fuerte-firefox.zip`. Passes Mozilla `web-ext lint` with **0 errors / 0 warnings / 0 notices**, and was confirmed to install as a temporary add-on in real Firefox 151.

## Security hardening

- Removed all `innerHTML` usage from `ui/popup.js`. The link list and toasts are now built with DOM APIs and `textContent`, eliminating the markup-injection surface (also resolves `web-ext` `UNSAFE_VAR_ASSIGNMENT` warnings).

---

# v2

Second pass: four new features, internationalization, onboarding, an honest
threat model, and store-submission assets for both Chrome and Firefox. The crypto
module (`vault/crypto.js`) and the vendored `ui/qrcode.js` are unchanged.

## New features (documented in README.md)

- **Decoy (duress) password.** A two-slot vault (real + decoy), each with its own
  random salt and key. The decoy slot is provisioned unconditionally at init and
  seeded with innocuous bookmarks so the on-disk shape is identical whether or not
  it is used. Unlock trial-decrypts both slots (always running both derivations
  before failing, for timing uniformity). Documented as plausible deniability of
  *content*, not a hidden volume — it does not defend against forensic disk
  analysis.
- **Auto-expiring entries.** Optional `expiresAt` and `maxOpens`; a policy sweep on
  unlock hard-deletes expired/over-limit records. Documented as an app-enforced
  auto-tidy, not guaranteed unrecoverable destruction.
- **Scheduled reveal.** Optional `unlockAt`; locked rows render as
  "Locked until <date>" with no open/copy actions and are not decrypted for
  display. Documented as a display rule, not a cryptographic seal.
- **Serverless encrypted sharing + QR.** `vault/share.js` packs a single link into
  a self-contained `CF1...` token (56-byte authenticated header + AES-256-GCM
  ciphertext) with a per-share passphrase, shown as text and as a QR canvas. No
  server is involved.

## Internationalization & onboarding (documented in README.md)

- Documented `_locales/` for 7 locales (en, es, de, fr, pt_BR, ru, ja), the
  `default_locale` / `__MSG_*__` manifest changes, and the `ui/i18n.js`
  `t()`/`applyI18n()` helpers.
- Documented the first-run onboarding overlay (`ui/onboarding.js`): welcome,
  master-password creation, optional decoy step, quick tour, finish.

## Threat model & disclaimer (README.md)

- Added a top-of-file **global disclaimer** and a full **Threat model & honest
  claims** section. Spells out what is encrypted vs. the plaintext policy metadata
  (`slot`, `expiresAt`, `maxOpens`, `openCount`, `unlockAt`), the limits of each
  feature, no password recovery, and the list of forbidden overpromising terms
  that are deliberately avoided.
- Updated the Features, Project Structure, and API Reference sections for the v2
  modules (`vault/share.js`, `ui/i18n.js`, `ui/onboarding.js`, `ui/shareui.js`,
  `ui/qrcode.js`, `_locales/`, `store-assets/`) and the expanded `vault/index.js`
  / `vault/share.js` exports.
- Added a **Build & Submit** section covering the Chrome Web Store and AMO flows
  and pointing at `store-assets/`.

## New store-submission assets (store-assets/)

- `store-assets/chrome/listing.md` — name, ≤132-char summary, full description,
  category suggestion (Productivity), single-purpose statement, per-permission
  justifications for `storage` and `clipboardWrite`, remote-code declaration
  ("No"), and a data-collection disclosure ("no data collected / no data
  transmitted") with the three Chrome certifications.
- `store-assets/chrome/promo-tiles.md` — specs for the 440×280 small tile and
  1400×560 marquee tile, plus a self-contained HTML template (and an optional
  Playwright snippet) to render both at exact pixel sizes.
- `store-assets/amo/listing.md` — name, summary, description, tags, categories
  (Privacy & Security / Bookmarks), an MIT license note, and a note that
  `data_collection_permissions: none` is already declared in the Firefox manifest.
- `store-assets/privacy-policy.md` — a real, short privacy policy: all data stored
  locally via `chrome.storage.local` / IndexedDB, encrypted, never transmitted, no
  analytics, no password recovery. Uses `[YOUR_CONTACT_EMAIL]` and
  `[YOUR_PRIVACY_POLICY_URL]` placeholders (no real email invented).
- `store-assets/screenshots.md` — the 5 screenshot scenes to capture at 1280×800
  with localizable captions mapped to existing i18n keys.

All store copy uses the honest claims wording and avoids the forbidden terms
(untraceable, hidden volume, unrecoverable, military-grade, "cryptographically
time-locked"). Contact / publisher / domain details are left as `[PLACEHOLDER]`.

## v2 verification & fixes

- **Bug fix (time-lock consistency).** `addLink`/`updateLink` now return a redacted
  locked stub (no url/title) when the saved entry is time-locked, mirroring the
  `getLinks` sweep — so a just-created time-locked entry shows "Locked until
  <date>" immediately instead of briefly revealing its URL until the next reload.
- **i18n token delimiter.** Switched the three substituted strings (`lockedUntil`,
  `cipherAria`, `confirmDelete`) from `$TOKEN$` to `{token}` across all 7 locales
  and the UI, clearing Firefox `web-ext` `MISSING_PLACEHOLDER` warnings → Firefox
  build lints **0 errors / 0 warnings / 0 notices**.
- **E2E (`test-e2e.mjs`, Playwright + real Chromium on the packaged `dist/`):**
  **26/26 assertions pass, 0 runtime errors**, covering onboarding (create master
  + decoy), add link, visible row actions, text cipher badge + display
  obfuscation, focusable rows (role=button/tabindex), encrypted **share → import
  round-trip** (CF1 token + QR canvas), **time-lock** rendering, **self-destruct**
  (maxOpens), **decoy-vault isolation** (decoy shows only seeded links; the real
  password re-reveals the real ones), and i18n proven in **English and Spanish**
  (`Desbloquear` / `Añadir enlace`).
- **Store images generated** (`generate-store-assets.mjs` → `store-assets/images/`):
  `promo-small-440x280.png`, `promo-marquee-1400x560.png`, and five
  `screenshot-N-1280x800.png` composites.
- **Packaging.** Rebuilt `dist/` + `dist-firefox/` (now including `_locales/`,
  `vault/share.js`, `ui/qrcode.js`, `ui/i18n.js`, `ui/onboarding.js`,
  `ui/shareui.js`) and the spec-compliant `caja-fuerte.zip` / `caja-fuerte-firefox.zip`.

## v2.1 — wider layout + customizable decoy links

- **Use the popup width.** Popup widened (460 → 520 px, max 600) and the add/edit
  form's short optional fields (Expires on / Max opens / Locked until) now sit in a
  wrapping `.form-row` instead of stacking, so the form is shorter and fills the
  width. The add/edit and decoy modals also scroll internally with a sticky header.
- **Customizable decoy ("fake") links.** The Decoy-password dialog now has a
  "Decoy bookmarks (optional)" editor (repeatable URL + Title rows, "Add another",
  per-row remove). `setDecoyPassword(realPw, decoyPw, decoyLinks)` validates the
  list (http/https only; title defaults to the URL) and seeds the decoy slot with
  the user's believable links, falling back to the built-in innocuous seeds when
  none are given — so the decoy vault looks personal and realistic. Crucially, no
  "decoy" marker is ever shown in the main UI, preserving deniability.
- Added 4 i18n keys (`decoyLinksLabel`, `decoyLinksHint`, `decoyAddRow`,
  `decoyRemoveAria`) across all 7 locales (now 111 keys each, in parity).
- **E2E:** extended to set a decoy password with custom fake links via the dialog
  and confirm the decoy unlock shows exactly those links (not the defaults) while
  hiding the real vault — **29/29 assertions pass, 0 runtime errors**; Firefox
  `web-ext lint` stays **0/0/0**; both zips rebuilt; store images regenerated.

## Firefox functional E2E (real browser, not just lint)

- Added `test-e2e-firefox.mjs` (Selenium WebDriver + geckodriver): installs
  `caja-fuerte-firefox.zip` as a TEMPORARY add-on in **real Firefox 151** (with a
  pre-seeded internal UUID so the `moz-extension://` popup URL is deterministic)
  and drives onboarding → add link → encrypted share → decoy isolation → i18n.
- **9/9 assertions pass in Firefox**, confirming at runtime (not just statically):
  the module event-page background + `chrome.runtime` messaging, IndexedDB + the
  AES-256-GCM sentinel/slot logic, the **decoy vault isolation** (decoy shows only
  seeded links, the real password re-reveals the real ones), **Web Crypto AES-GCM
  with AAD** for the `CF1` share token, the **vendored QR encoder** rendering to a
  canvas, and `chrome.i18n` message resolution. So the extension is now verified
  end-to-end in both Chrome (Playwright, 29/29) and Firefox (Selenium, 9/9).

## v2.2 — full-height layout, capture current page, link avatars

- **Full vertical height.** The popup now fills its maximum height (~600px) with a
  scrolling list and a pinned "Add link" button, instead of shrinking to content.
  A new header **"Open in a tab"** button opens the vault as a full browser tab
  (`ui/popup.html?view=tab`) that uses the **entire window height** (`100vh`,
  centered) — a toolbar popup can't exceed ~600px, a tab can.
- **Capture the current page.** New header **"Add current page"** button reads the
  active tab's URL + title (via the new `activeTab` permission, granted only on
  that click) and pre-fills the add form. Works in Chrome and Firefox; internal/
  extension pages are skipped gracefully.
- **Colored letter avatars.** Each row shows a favicon-like colored initial derived
  from the title (hash → HSL). Fully local — no favicon fetch, no domain leak.
- Added the `activeTab` permission to both manifests (+ store justification) and 3
  i18n keys (`addCurrentPage`, `openInTab`, `noPageToAdd`) across all 7 locales
  (now 114 keys each, in parity).
- **Verified:** Chrome E2E **31/31** (+3 i18n) including avatars, full-height, and
  open-in-tab; Firefox E2E **9/9**; `web-ext lint` **0/0/0**; both zips rebuilt;
  store images regenerated.
