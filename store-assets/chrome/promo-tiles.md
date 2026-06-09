# Chrome Web Store promotional tiles — Caja Fuerte

The Chrome Web Store accepts two promotional images. Both are optional but the
small tile is strongly recommended (it is used in search/category placements).

| Tile         | Size (px)  | Format     | Where it shows                         |
|--------------|------------|------------|----------------------------------------|
| Small tile   | 440 × 280  | PNG or JPEG| Search results, category pages         |
| Marquee tile | 1400 × 560 | PNG or JPEG| Featured / curated collections         |

Design rules:
- No transparency (flat background); no border.
- Keep text minimal and high-contrast; avoid placing critical text within ~20 px
  of any edge (safe area).
- Do NOT use forbidden marketing terms (untraceable, hidden volume, unrecoverable,
  military-grade, "cryptographically time-locked"). Allowed taglines below.
- Reuse the brand: dark slate background, the lock icon (ui/icons/lock-icon-128.png),
  an accent color (e.g. teal/green) for the wordmark.

Approved taglines (pick one per tile):
- "Encrypted, local-only link vault."
- "Decoy password. Auto-expiring links. Encrypted sharing."
- "Your private links, encrypted on your device."

---

## HTML template idea (render to PNG)

Both tiles can be produced from a single HTML file you open in the browser (or
render headlessly with the project's Playwright) and screenshot at the exact
pixel size. Use forward-slash file paths. No build step required.

Suggested workflow:
1. Save the HTML below as `store-assets/chrome/tile.html`.
2. Open it, or render with Playwright at the device-scale you want.
3. Screenshot the `#tile` element clipped to its exact box.

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  :root { --bg:#0f172a; --bg2:#1e293b; --accent:#2dd4bf; --text:#f1f5f9; --muted:#94a3b8; }
  * { margin:0; box-sizing:border-box; }
  body { background:#000; font-family:'Segoe UI',system-ui,sans-serif; }

  /* SMALL TILE 440x280 — set .small on #tile */
  .small  { width:440px;  height:280px;  padding:28px; }
  /* MARQUEE TILE 1400x560 — set .marquee on #tile */
  .marquee{ width:1400px; height:560px;  padding:72px; }

  #tile {
    background:linear-gradient(135deg, var(--bg) 0%, var(--bg2) 100%);
    color:var(--text);
    display:flex; flex-direction:column; justify-content:center;
    gap:14px; overflow:hidden;
  }
  .marquee#tile { flex-direction:row; align-items:center; gap:56px; }

  .logo { width:72px; height:72px; }
  .marquee .logo { width:160px; height:160px; }

  .wordmark { font-size:34px; font-weight:800; letter-spacing:.2px; }
  .marquee .wordmark { font-size:72px; }
  .accent { color:var(--accent); }

  .tagline { font-size:18px; color:var(--muted); line-height:1.35; max-width:340px; }
  .marquee .tagline { font-size:30px; max-width:760px; }

  .pills { display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; }
  .pill {
    font-size:13px; color:var(--text);
    background:rgba(45,212,191,.14); border:1px solid rgba(45,212,191,.4);
    border-radius:999px; padding:4px 10px;
  }
  .marquee .pill { font-size:20px; padding:8px 16px; }
  .col { display:flex; flex-direction:column; gap:14px; }
</style>
</head>
<body>
  <!-- Toggle class: "small" for 440x280, "marquee" for 1400x560 -->
  <div id="tile" class="small">
    <img class="logo" src="../../ui/icons/lock-icon-128.png" alt="">
    <div class="col">
      <div class="wordmark">Caja <span class="accent">Fuerte</span></div>
      <div class="tagline">Encrypted, local-only link vault.</div>
      <div class="pills">
        <span class="pill">Decoy password</span>
        <span class="pill">Auto-expiring</span>
        <span class="pill">Scheduled reveal</span>
        <span class="pill">Encrypted sharing</span>
      </div>
    </div>
  </div>
</body>
</html>
```

### Rendering both sizes with Playwright (optional helper)

```js
// node render-tiles.mjs  (uses the dev playwright already in node_modules)
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const url = pathToFileURL(resolve('store-assets/chrome/tile.html')).href;
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
await page.goto(url);

for (const [cls, file] of [['small','promo-small-440x280.png'],
                           ['marquee','promo-marquee-1400x560.png']]) {
  await page.evaluate((c) => { document.getElementById('tile').className = c; }, cls);
  const el = page.locator('#tile');
  await el.screenshot({ path: `store-assets/chrome/${file}` });
}
await browser.close();
```

This yields pixel-exact `promo-small-440x280.png` and
`promo-marquee-1400x560.png` ready for upload. Adjust colors/wordmark to taste;
keep taglines from the approved list above.
