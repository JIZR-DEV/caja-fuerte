# addons.mozilla.org (AMO) listing — Caja Fuerte

Copy/paste source for the AMO developer hub. Upload the Firefox build
(`caja-fuerte-firefox.zip`). The Firefox manifest already declares
`browser_specific_settings.gecko.data_collection_permissions.required: ["none"]`,
so AMO will surface "No data collected" automatically — keep the listing
consistent with that.

All wording uses the HONEST claims from the contract (Section 2). Forbidden
marketing terms (untraceable, hidden volume, unrecoverable, military-grade,
"cryptographically time-locked") are deliberately NOT used.

Replace every `[PLACEHOLDER]` before publishing.

---

## Add-on name

```
Caja Fuerte — Encrypted Personal Vault
```

## Summary (AMO short description, ≤ 250 chars)

```
An encrypted, local-only vault for links, secure notes and passwords.
AES-256-GCM, no server, no tracking. Decoy (duress) password, password
generator, encrypted tags, light/dark theme, and serverless encrypted sharing
with a QR code.
```

## Description (full)

```
Caja Fuerte keeps your private links, secure notes and passwords in an
encrypted vault that never leaves your device.

Each URL, title, note, username, password and tag is encrypted with
AES-256-GCM, using a key derived from your master password with PBKDF2
(SHA-256, 600,000 iterations). The key is held in memory only and is never
persisted, so the vault re-locks when the popup closes or Firefox unloads the
extension.

New in v3: three entry types with filter chips, a built-in password generator
and local strength meter, encrypted tags, a light/dark/auto theme, and
clipboard auto-clear 30 seconds after copying a secret (while the popup stays
open).

No account. No server. No sync. No analytics or telemetry. Everything is stored
locally in your own Firefox profile (extension storage and IndexedDB). The
add-on collects no data — this is declared in the manifest as
data_collection_permissions: none.

FEATURES

• Decoy (duress) password — a second password that opens a separate, innocuous
  set of bookmarks. If you are forced to unlock, you can hand over the decoy
  while your real entries stay encrypted and out of sight. This protects the
  contents of your real entries; it does not hide that a second dataset exists
  from forensic disk analysis. Plausible deniability of content, not a hidden
  volume.

• Auto-expiring entries — set an expiry date or a maximum number of opens. The
  app deletes the record on the next unlock once it expires. This is an
  app-enforced auto-tidy, not a guarantee of unrecoverable destruction.

• Scheduled reveal — keep an entry hidden until a date you pick. This is a
  display rule enforced by the app, not a cryptographic seal; the entry stays
  encrypted under your master key throughout.

• Serverless encrypted sharing — turn a single link into a self-contained
  encrypted code and QR. The recipient needs both the code and a separate
  passphrase, sent through a different channel. Nothing touches any server.

• Encrypted backup — export the whole vault to a file encrypted under a
  passphrase you choose, and restore it on a fresh install or new device. The
  backup never contains plaintext.

• Display ciphers — optional Morse / Binary / Caesar / Atbash styling that only
  changes how a URL looks in the list. Cosmetic; AES-256-GCM is the real
  protection.

• Auto-lock after a configurable inactivity timeout (default 5 minutes).

• Available in 7 languages: English, Spanish, German, French, Portuguese
  (Brazil), Russian, Japanese.

HONEST NOTES

There is no password recovery — if you forget your master password, the data
cannot be decrypted. The expiry and scheduled-reveal features are app-level
conveniences, not a replacement for full-disk encryption on your device.

PERMISSIONS

Only "storage" (keep the encrypted vault on your device), "clipboardWrite"
(copy a URL when you click Copy) and "activeTab" (read the current tab's URL/
title only when you click "Add current page"). No host permissions and no
network access.
```

## Tags (AMO allows up to ~10 short tags)

```
encryption, privacy, bookmarks, vault, security, local-only, password,
no-tracking, sharing, qr-code
```

## Categories

- Primary: **Privacy & Security**
- Secondary: **Bookmarks**

## License

Suggested: **MIT License** for the extension source. The vendored
`ui/qrcode.js` is already MIT. Pick a license in the AMO "License" field
(MIT recommended) and ensure a matching LICENSE file ships in the repo.

```
Source-code license: MIT (recommended).
Bundled third-party: ui/qrcode.js — MIT.
```

## Data collection note (already in the manifest)

```
The Firefox manifest declares browser_specific_settings.gecko.
data_collection_permissions.required = ["none"]. AMO will display "This add-on
requires no data collection." No additional data-collection consent screen is
needed because the add-on collects and transmits nothing.
```

## Privacy policy URL

```
https://gist.github.com/JIZR-DEV/5bba2e6c23937833ecac3372de1ce829
```
(See store-assets/privacy-policy.md for the text; it is hosted at the gist above.)

## Support / contact

```
Support email: joseignaciozavalarocha@gmail.com
Support site (optional): https://github.com/JIZR-DEV
Author / publisher: José Ignacio Zavala Rocha (JIZR-DEV)
```

## Compatibility (from the manifest)

```
Firefox desktop: 140.0+   (strict_min_version)
Firefox for Android: 142.0+   (gecko_android.strict_min_version)
```

## Required assets

- Icon: 128×128 (ships as ui/icons/lock-icon-128.png).
- Screenshots: see ../screenshots.md (1280×800 scenes work for AMO too; AMO has
  no fixed screenshot dimension but consistent 1280×800 keeps both stores in
  sync).
