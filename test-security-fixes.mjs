/**
 * Regression E2E for the security/logic fixes from the vault-core audit:
 *   - Slot isolation: a DECOY session cannot delete / open / update a REAL-slot id
 *   - Real data survives a hostile decoy session
 *   - URL scheme allowlist: javascript:/data: are rejected on addLink
 *   - Inactivity auto-lock actually fires while the popup is open
 *   - Share passphrase carries high entropy
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(__dirname, 'dist');
const MASTER = 'MasterClave123';
const DECOY = 'DecoyClave456';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let passed = 0, failed = 0;
function assert(cond, phase, msg) {
  console.log(`  ${cond ? '✓' : '✗'} [${cond ? 'PASS' : 'FAIL'}] ${phase}: ${msg}`);
  cond ? passed++ : failed++;
}

let ctx, page;
const msg = (m) => page.evaluate((m) => new Promise(res => chrome.runtime.sendMessage(m, res)), m);

async function unlockWith(pw) {
  await page.click('#lock-btn').catch(() => {});
  await page.waitForFunction(() => { const s = document.getElementById('locked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  await page.fill('#password-input', pw);
  await page.click('#unlock-form button[type="submit"]');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 6000 });
  await sleep(300);
}

async function run() {
  console.log('\n=== CAJA FUERTE - SECURITY FIXES E2E ===\n');
  const dir = path.join(__dirname, '.test-profile-sec');
  fs.rmSync(dir, { recursive: true, force: true });
  ctx = await chromium.launchPersistentContext(dir, {
    headless: false, viewport: { width: 460, height: 720 }, locale: 'en-US',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-default-browser-check', '--lang=en-US'],
  });
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  const extId = sw.url().split('/')[2];
  page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/ui/popup.html`, { waitUntil: 'domcontentloaded' });

  // Onboarding (real + decoy)
  const waitStep = (n) => page.waitForFunction((n) => { const p = [...document.querySelectorAll('.cf-ob-dots .cf-ob-pip')]; return (p.findIndex(x => x.classList.contains('cf-ob-active')) + 1) === n; }, n, { timeout: 8000 });
  const fill = async (v) => { const ins = await page.$$('.cf-ob-overlay .cf-ob-field input'); await ins[0].fill(v); await ins[1].fill(v); };
  await page.waitForSelector('.cf-ob-overlay', { timeout: 6000 });
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(2); await fill(MASTER);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(3); await fill(DECOY);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(4);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(5);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });

  // Add a REAL-slot link via the UI so it renders, then capture its id
  await page.click('#add-btn');
  await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
  await page.fill('#link-url', 'https://github.com');
  await page.fill('#link-title', 'RealSecret');
  await page.click('#add-link-form button[type="submit"]');
  await page.waitForFunction(() => [...document.querySelectorAll('.link-item-title')].some(e => e.textContent.trim() === 'RealSecret'), { timeout: 5000 });
  assert(true, 'SETUP', 'Real link added via UI');
  const st0 = await msg({ action: 'getState' });
  const realRec = (st0.links || []).find(l => l.title === 'RealSecret');
  const realId = Number(realRec.id);

  // --- URL scheme allowlist ---
  const jsResp = await msg({ action: 'addLink', link: { url: 'javascript:alert(1)', title: 'evil', cipher: 'none' } });
  assert(jsResp && jsResp.success === false && /http\(s\)/i.test(jsResp.error || ''), 'SCHEME', `javascript: URL rejected (${jsResp.error})`);
  const dataResp = await msg({ action: 'addLink', link: { url: 'data:text/html,<script>1</script>', title: 'evil2', cipher: 'none' } });
  assert(dataResp && dataResp.success === false, 'SCHEME', 'data: URL rejected');

  // --- Share passphrase entropy (length proxy) ---
  await page.hover('.link-item');
  await page.click('.link-item [data-act="share"]');
  await page.waitForSelector('.cf-share-overlay', { timeout: 4000 });
  const pass = await page.$eval('.cf-share-overlay .cf-share-input', e => e.value);
  const symbols = pass.replace(/-/g, '').length;
  assert(symbols >= 20, 'ENTROPY', `Passphrase has ${symbols} symbols (~${Math.round(symbols * 5)} bits)`);
  await page.keyboard.press('Escape');
  await sleep(200);

  // --- Slot isolation: switch to DECOY and attack the real id ---
  await unlockWith(DECOY);
  const decoyTitles = await page.$$eval('.link-item .link-item-title', els => els.map(e => e.textContent.trim()));
  assert(!decoyTitles.includes('RealSecret'), 'ISOLATION', 'Decoy session does not list the real link');

  const del = await msg({ action: 'deleteLink', id: realId });
  assert(del && del.success === false, 'ISOLATION', `Decoy cannot deleteLink(realId) (${del.error})`);
  const open = await msg({ action: 'openLink', id: realId });
  assert(open && open.success === false, 'ISOLATION', `Decoy cannot openLink(realId) (${open.error})`);
  const upd = await msg({ action: 'updateLink', id: realId, updates: { title: 'HACKED', expiresAt: 1 } });
  assert(upd && upd.success === false, 'ISOLATION', `Decoy cannot updateLink(realId) (${upd.error})`);

  // --- Real data survived the hostile decoy session ---
  await unlockWith(MASTER);
  const realTitles = await page.$$eval('.link-item .link-item-title', els => els.map(e => e.textContent.trim()));
  assert(realTitles.includes('RealSecret'), 'INTEGRITY', 'Real link survived the decoy session intact');
  const stillOpens = await msg({ action: 'openLink', id: realId });
  assert(stillOpens && stillOpens.success === true && stillOpens.url === 'https://github.com', 'INTEGRITY', 'Real link still opens with correct URL (not corrupted)');

  // --- Inactivity auto-lock fires while popup is open ---
  await msg({ action: 'setAutoLockTimeout', timeout: 2000 });
  await page.reload({ waitUntil: 'domcontentloaded' }); // popup picks up the new timeout from getState
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  // stay idle (no mouse/keyboard) and let the inactivity watcher lock it
  await page.waitForFunction(() => { const s = document.getElementById('locked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 8000 });
  assert(true, 'AUTOLOCK', 'Inactivity auto-lock locked the vault while the popup was idle');

  console.log(`\n=== PASSED: ${passed}  FAILED: ${failed}  TOTAL: ${passed + failed} ===\n`);
}

run()
  .catch(async (err) => { failed++; console.error('\nFATAL:', err.message); })
  .finally(async () => {
    if (ctx) { try { await ctx.close(); } catch {} }
    fs.rmSync(path.join(__dirname, '.test-profile-sec'), { recursive: true, force: true });
    process.exit(failed > 0 ? 1 : 0);
  });
