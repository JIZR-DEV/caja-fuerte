/**
 * Focused E2E for the DONATION module (Playwright + Chromium, dist/).
 * onboarding -> unlocked -> open overflow menu -> "Support the project"
 *   -> assert dialog + both buttons -> Escape closes
 *   -> reopen -> click Ko-fi -> assert new tab targets ko-fi.com + dialog closes
 *   -> reopen -> click PayPal -> assert new tab targets paypal.com
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = path.join(__dirname, 'dist');
const MASTER = 'MasterClave123';
const DECOY = 'DecoyClave456';

let passed = 0, failed = 0;
const pageErrors = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function assert(cond, phase, msg) {
  const icon = cond ? '✓' : '✗';
  console.log(`  ${icon} [${cond ? 'PASS' : 'FAIL'}] ${phase}: ${msg}`);
  cond ? passed++ : failed++;
}

let context, page;

async function run() {
  console.log('\n=== CAJA FUERTE - DONATION E2E (dist/) ===\n');
  const userDataDir = path.join(__dirname, '.test-profile-donate');
  fs.rmSync(userDataDir, { recursive: true, force: true });

  context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 460, height: 720 },
    locale: 'en-US',
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run', '--no-default-browser-check', '--lang=en-US',
    ],
  });
  context.on('serviceworker', sw => sw.on('console', m => { if (m.type() === 'error') pageErrors.push('[sw] ' + m.text()); }));

  let sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 10000 }).catch(() => null);
  const extId = sw ? sw.url().split('/')[2] : null;
  assert(!!extId, 'LOAD', `Extension id: ${extId}`);
  if (!extId) throw new Error('extension not loaded');

  page = await context.newPage();
  page.on('pageerror', e => pageErrors.push('[pageerror] ' + e.message));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push('[console] ' + m.text()); });
  await page.goto(`chrome-extension://${extId}/ui/popup.html`, { waitUntil: 'domcontentloaded' });

  // ---- Onboarding -> unlocked ----
  const waitObStep = (n) => page.waitForFunction((n) => {
    const pips = [...document.querySelectorAll('.cf-ob-dots .cf-ob-pip')];
    return (pips.findIndex(p => p.classList.contains('cf-ob-active')) + 1) === n;
  }, n, { timeout: 8000 });
  async function fillObInputs(v) {
    const ins = await page.$$('.cf-ob-overlay .cf-ob-field input');
    await ins[0].fill(v); await ins[1].fill(v);
  }
  await page.waitForSelector('.cf-ob-overlay', { timeout: 6000 });
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');
  await waitObStep(2); await fillObInputs(MASTER);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');
  await waitObStep(3); await fillObInputs(DECOY);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');
  await waitObStep(4); await page.click('.cf-ob-overlay .cf-ob-btn-primary');
  await waitObStep(5); await page.click('.cf-ob-overlay .cf-ob-btn-primary');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  assert(true, 'SETUP', 'Onboarding done -> vault unlocked');

  // ---- Open overflow menu, assert the donate item exists ----
  await page.click('#menu-btn');
  await page.waitForSelector('#header-menu:not(.hidden)', { timeout: 3000 });
  const donateItem = await page.$('#header-menu [data-menu="donate"]');
  assert(!!donateItem, 'MENU', 'Overflow menu has a "donate" item');
  const donateLabel = await page.$eval('#header-menu [data-menu="donate"] span', e => e.textContent.trim());
  assert(/support the project/i.test(donateLabel), 'I18N', `Donate item label resolved ("${donateLabel}")`);

  // ---- Open the donate dialog ----
  await page.click('#header-menu [data-menu="donate"]');
  await page.waitForSelector('#donate-modal:not(.hidden)', { timeout: 3000 });
  assert(true, 'OPEN', 'Donate dialog opened from the menu');
  const kofiText = await page.$eval('#donate-kofi span', e => e.textContent.trim());
  const ppText = await page.$eval('#donate-paypal span', e => e.textContent.trim());
  assert(/ko-?fi/i.test(kofiText), 'BTN', `Ko-fi button present ("${kofiText}")`);
  assert(/paypal/i.test(ppText), 'BTN', `PayPal button present ("${ppText}")`);
  const dir = path.join(__dirname, 'screenshots');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, 'donate-01-dialog.png') });

  const waitDonateHidden = () => page.waitForFunction(
    () => document.getElementById('donate-modal').classList.contains('hidden'),
    { timeout: 3000 });

  // ---- Escape closes ----
  await page.keyboard.press('Escape');
  await waitDonateHidden();
  assert(true, 'ESC', 'Escape closes the donate dialog');

  // ---- Click outside closes ----
  await page.click('#menu-btn');
  await page.click('#header-menu [data-menu="donate"]');
  await page.waitForSelector('#donate-modal:not(.hidden)', { timeout: 3000 });
  await page.mouse.click(5, 5); // click on the overlay backdrop
  await waitDonateHidden().catch(() => {});
  const closedByBackdrop = await page.$eval('#donate-modal', e => e.classList.contains('hidden'));
  assert(closedByBackdrop, 'BACKDROP', 'Click outside closes the donate dialog');

  // helper: open dialog, click a donate button, capture the new tab URL
  async function clickDonateAndCaptureUrl(btnSelector) {
    await page.click('#menu-btn');
    await page.click('#header-menu [data-menu="donate"]');
    await page.waitForSelector('#donate-modal:not(.hidden)', { timeout: 3000 });
    const tabPromise = context.waitForEvent('page', { timeout: 5000 });
    await page.click(btnSelector);
    const tab = await tabPromise;
    const url = tab.url();
    await tab.close().catch(() => {});
    return url;
  }

  // ---- Ko-fi button opens the external page + dialog closes ----
  const kofiUrl = await clickDonateAndCaptureUrl('#donate-kofi');
  assert(/ko-fi\.com\/jizr_dev/i.test(kofiUrl), 'KOFI', `Ko-fi opens external tab (${kofiUrl})`);
  const closedAfterKofi = await page.$eval('#donate-modal', e => e.classList.contains('hidden'));
  assert(closedAfterKofi, 'KOFI', 'Dialog closes after clicking Ko-fi');

  // ---- PayPal button opens the external page ----
  const ppUrl = await clickDonateAndCaptureUrl('#donate-paypal');
  assert(/paypal\.com\/paypalme\/JIZRxxx/i.test(ppUrl), 'PAYPAL', `PayPal opens external tab (${ppUrl})`);

  // ---- No runtime errors ----
  await sleep(200);
  if (pageErrors.length) pageErrors.forEach(e => console.log('   ' + e));
  assert(pageErrors.length === 0, 'NO-ERRORS', `Captured page errors: ${pageErrors.length}`);

  console.log(`\n=== PASSED: ${passed}  FAILED: ${failed}  TOTAL: ${passed + failed} ===\n`);
}

run()
  .catch(async (err) => { failed++; console.error('\nFATAL:', err.message); if (err.stack) console.error(err.stack.split('\n').slice(0, 6).join('\n')); })
  .finally(async () => {
    if (context) { try { await context.close(); } catch {} }
    fs.rmSync(path.join(__dirname, '.test-profile-donate'), { recursive: true, force: true });
    process.exit(failed > 0 ? 1 : 0);
  });
