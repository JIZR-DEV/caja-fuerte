# Privacy Policy — Caja Fuerte

_Last updated: 2026-06-09_

Caja Fuerte is a browser extension (Chrome and Firefox) that stores your private
links, secure notes and passwords in an encrypted, local-only vault. This policy
explains exactly what the extension does and does not do with your information.

## Summary

Caja Fuerte does not collect, transmit, sell, or share any personal data. There
is no account, no server, no sync, and no analytics. Everything stays on your
own device.

## What data the extension handles

- The entries you save — links (URL and title), secure notes (title and
  content), and passwords (name, username, secret, optional site URL) — plus
  your tags and per-entry settings such as expiry date, maximum opens, and
  scheduled-reveal date.
- A salt and an encrypted verification value used to check your master password.
- Your auto-lock timeout and theme preferences.

## Where it is stored

All of this data is stored locally on your device, inside your own browser
profile, using:

- `chrome.storage.local` (the salt, the encrypted verification value, and
  settings), and
- IndexedDB (the encrypted link records).

The extension never uses `chrome.storage.sync` and never writes your data to any
remote location.

## How it is protected

Your URLs, titles, note contents, usernames, passwords and tags are encrypted
with AES-256-GCM. The encryption key is derived from your master password using
PBKDF2 (SHA-256, 600,000 iterations) and is held in memory only — it is never
written to disk. The vault automatically locks when the popup closes or the
browser unloads the extension.

Some per-entry metadata (the entry type — link, note or password — plus expiry
date, maximum opens, scheduled-reveal date, and which slot a record belongs to)
is stored as plaintext flags so the app can manage entries without decrypting
them. This metadata does not contain any of your entry contents, which remain
encrypted.

## What is NOT collected or transmitted

- No browsing history.
- No analytics, telemetry, crash reporting, or usage tracking.
- No advertising identifiers.
- No personal information sent to us or to any third party.

The extension makes no network requests. The "serverless encrypted sharing"
feature produces a self-contained encrypted code (and optional QR image) on your
device; you choose how to send it, and it does not pass through any server we
operate.

## Permissions

- `storage` — to keep your encrypted vault on your own device.
- `clipboardWrite` — to copy a URL, username, password or note to your clipboard
  when you click Copy, and to overwrite the clipboard 30 seconds after copying a
  secret (while the popup remains open).
- `activeTab` — granted only when you click "Add current page". It gives the
  extension temporary, one-time access to the current tab's URL and title so it
  can pre-fill the add-link form. It grants no ongoing access, never reads the
  page's contents, and is never used to track your browsing.

No host permissions are requested, and the extension has no access to the
content of the web pages you visit.

The optional "Support the project" links (Ko-fi, PayPal) simply open an external
donation page in a new tab when you click them; no payment is processed inside
the extension and no personal data is collected or transmitted by it.

## Data retention and deletion

Your data remains on your device until you delete entries, remove the extension,
or clear your browser profile data. Uninstalling the extension removes its
stored data according to your browser's normal extension-removal behavior.

## No password recovery

Your master password is never stored and cannot be recovered. If you forget it,
the encrypted data cannot be decrypted. The auto-expiring and scheduled-reveal
features are convenience policies enforced by the app and are not a substitute
for full-disk encryption on your device.

## Children's privacy

The extension is not directed at children and collects no data from anyone.

## Changes to this policy

If this policy changes, the updated version will be published at
https://gist.github.com/JIZR-DEV/5bba2e6c23937833ecac3372de1ce829 with a new "Last updated" date.

## Contact

Questions about this policy can be sent to joseignaciozavalarocha@gmail.com.
