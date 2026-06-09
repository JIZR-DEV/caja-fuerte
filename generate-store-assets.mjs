/**
 * Renders store graphics into store-assets/images/ with Playwright:
 *   - promo-small-440x280.png   (Chrome Web Store small tile, required)
 *   - promo-marquee-1400x560.png(Chrome Web Store marquee tile, optional)
 *   - screenshot-1..5-1280x800.png (store screenshots: existing verified
 *     popup captures composited on a branded backdrop with a caption)
 * No extension needed; pure HTML rendered to exact pixel sizes.
 */
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'store-assets', 'images');
fs.mkdirSync(OUT, { recursive: true });

const BG = '#0d1117', CARD = '#161b22', ACCENT = '#58a6ff', TEXT = '#e6edf3', SUB = '#8b949e', BORDER = '#30363d';
const LOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="${ACCENT}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><circle cx="12" cy="16" r="1"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;

function promoHTML(w, h, opts) {
  const big = w >= 1000;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{margin:0;box-sizing:border-box;font-family:-apple-system,'Segoe UI',Roboto,sans-serif}
  html,body{width:${w}px;height:${h}px;overflow:hidden}
  .wrap{width:${w}px;height:${h}px;display:flex;align-items:center;gap:${big?'48':'18'}px;
    padding:0 ${big?'72':'26'}px;background:radial-gradient(900px 500px at 78% -20%, #1b2942 0%, ${BG} 60%);color:${TEXT}}
  .badge{flex-shrink:0;width:${big?'150':'78'}px;height:${big?'150':'78'}px;border-radius:${big?'34':'18'}px;
    background:${CARD};border:1px solid ${BORDER};display:flex;align-items:center;justify-content:center;
    box-shadow:0 0 40px rgba(88,166,255,.25)}
  .badge svg{width:${big?'86':'46'}px;height:${big?'86':'46'}px}
  h1{font-size:${big?'58':'30'}px;font-weight:700;letter-spacing:-.5px;
    background:linear-gradient(120deg,${TEXT},${ACCENT});-webkit-background-clip:text;-webkit-text-fill-color:transparent}
  p{font-size:${big?'25':'13'}px;color:${SUB};margin-top:${big?'14':'7'}px;line-height:1.4;max-width:${big?'820':'300'}px}
  .pills{margin-top:${big?'22':'12'}px;display:flex;flex-wrap:wrap;gap:${big?'10':'6'}px}
  .pill{font-size:${big?'15':'10'}px;color:${ACCENT};border:1px solid ${BORDER};background:${CARD};
    border-radius:999px;padding:${big?'7px 14px':'4px 9px'}}
  </style></head><body><div class="wrap">
    <div class="badge">${LOCK}</div>
    <div>
      <h1>Caja Fuerte</h1>
      <p>${opts.tagline}</p>
      <div class="pills">${opts.pills.map(t => `<span class="pill">${t}</span>`).join('')}</div>
    </div>
  </div></body></html>`;
}

function shotHTML(w, h, imgUrl, caption) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{margin:0;box-sizing:border-box;font-family:-apple-system,'Segoe UI',Roboto,sans-serif}
  html,body{width:${w}px;height:${h}px;overflow:hidden}
  .wrap{width:${w}px;height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:center;
    gap:26px;background:radial-gradient(1000px 600px at 50% -10%, #1b2942 0%, ${BG} 62%)}
  .cap{font-size:30px;font-weight:600;color:${TEXT};text-align:center;max-width:1000px}
  .cap b{color:${ACCENT}}
  .frame{border:1px solid ${BORDER};border-radius:18px;overflow:hidden;background:${CARD};
    box-shadow:0 24px 70px rgba(0,0,0,.55)}
  .frame img{display:block;height:560px;width:auto}
  </style></head><body><div class="wrap">
    <div class="cap">${caption}</div>
    <div class="frame"><img src="${imgUrl}"></div>
  </div></body></html>`;
}

async function render(page, html, w, h, outName) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(OUT, outName), clip: { x: 0, y: 0, width: w, height: h } });
  console.log('  ✓ store-assets/images/' + outName);
}

const SCENES = [
  { file: 'v2-01-onboarding.png', cap: 'Guided <b>onboarding</b> — set a master password in seconds' },
  { file: 'v2-02-link-actions.png', cap: 'Your links, <b>encrypted</b> — open, copy or share from each row' },
  { file: 'v2-05-decoy.png', cap: 'A <b>decoy password</b> opens a separate, innocuous vault' },
  { file: 'v2-04-timelock.png', cap: '<b>Time-lock</b> and <b>auto-expiring</b> entries' },
  { file: 'v2-03-share.png', cap: '<b>Serverless</b> encrypted sharing with a scannable QR code' },
];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  console.log('Promo tiles:');
  await render(page, promoHTML(440, 280, {
    tagline: 'Encrypted link vault with a decoy password, auto-expiring links and serverless sharing.',
    pills: ['AES-256-GCM', 'Local-only', 'Decoy vault', 'No tracking'],
  }), 440, 280, 'promo-small-440x280.png');
  await render(page, promoHTML(1400, 560, {
    tagline: 'An encrypted, local-only vault for your private links — with a duress decoy password, auto-expiring and time-locked entries, and serverless encrypted sharing.',
    pills: ['AES-256-GCM', 'PBKDF2 600k', 'Decoy / duress', 'Auto-expiring', 'Time-lock', 'Encrypted QR share', '7 languages'],
  }), 1400, 560, 'promo-marquee-1400x560.png');

  console.log('Store screenshots (1280x800):');
  const shotsDir = path.join(__dirname, 'screenshots');
  let n = 0;
  for (const s of SCENES) {
    const src = path.join(shotsDir, s.file);
    if (!fs.existsSync(src)) { console.log('  (skip, missing ' + s.file + ')'); continue; }
    n++;
    // Inline as a data URI so the <img> always loads (file:// can be blocked).
    const dataUri = 'data:image/png;base64,' + fs.readFileSync(src).toString('base64');
    await render(page, shotHTML(1280, 800, dataUri, s.cap), 1280, 800, `screenshot-${n}-1280x800.png`);
  }

  await browser.close();
  console.log(`\nDone: 2 promo tiles + ${n} screenshots in store-assets/images/`);
}
main().catch(e => { console.error(e); process.exit(1); });
