/**
 * E2E for the encrypted backup feature (export in one profile, restore in a
 * FRESH profile — i.e. simulating a reinstall / new device).
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import os from 'os';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(__dirname, 'dist');
const BACKUP_PASS = 'BackupPass123';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let passed = 0, failed = 0;
function assert(cond, phase, msg) {
  console.log(`  ${cond ? '✓' : '✗'} [${cond ? 'PASS' : 'FAIL'}] ${phase}: ${msg}`);
  cond ? passed++ : failed++;
}

async function onboard(page, master) {
  const waitStep = (n) => page.waitForFunction((n) => { const p = [...document.querySelectorAll('.cf-ob-dots .cf-ob-pip')]; return (p.findIndex(x => x.classList.contains('cf-ob-active')) + 1) === n; }, n, { timeout: 8000 });
  const fill = async (v) => { const ins = await page.$$('.cf-ob-overlay .cf-ob-field input'); await ins[0].fill(v); await ins[1].fill(v); };
  await page.waitForSelector('.cf-ob-overlay', { timeout: 6000 });
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(2); await fill(master);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(3); // skip decoy
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(4);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary'); await waitStep(5);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
}

async function addLink(page, url, title) {
  await page.click('#add-btn');
  await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
  await page.fill('#link-url', url);
  await page.fill('#link-title', title);
  await page.click('#add-link-form button[type="submit"]');
  await page.waitForFunction((t) => [...document.querySelectorAll('.link-item-title')].some(e => e.textContent.trim() === t), title, { timeout: 5000 });
}

async function launch(profile) {
  const dir = path.join(__dirname, profile);
  fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: false, viewport: { width: 460, height: 720 }, locale: 'en-US', acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-default-browser-check', '--lang=en-US'],
  });
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  const id = sw.url().split('/')[2];
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${id}/ui/popup.html`, { waitUntil: 'domcontentloaded' });
  return { ctx, page, dir };
}

const backupFile = path.join(os.tmpdir(), 'cf-test-backup.cfb');

async function run() {
  console.log('\n=== CAJA FUERTE - ENCRYPTED BACKUP E2E ===\n');

  // ---- Profile A: create vault, add links, EXPORT ----
  const A = await launch('.test-profile-bkpA');
  await onboard(A.page, 'MasterClave123');
  await addLink(A.page, 'https://github.com', 'AlphaLink');
  await addLink(A.page, 'https://example.org', 'BetaLink');

  // mismatch guard
  await A.page.click('#menu-btn');
  await A.page.click('#header-menu [data-menu="export"]');
  await A.page.waitForSelector('#export-modal:not(.hidden)', { timeout: 3000 });
  await A.page.fill('#export-pass', BACKUP_PASS);
  await A.page.fill('#export-pass2', 'different');
  await A.page.click('#export-form button[type="submit"]');
  await sleep(200);
  const mismatchShown = await A.page.$eval('#export-error', e => !e.classList.contains('hidden'));
  assert(mismatchShown, 'EXPORT', 'Mismatched passphrases are rejected');

  // real export -> capture the downloaded file
  await A.page.fill('#export-pass2', BACKUP_PASS);
  const dlPromise = A.ctx.waitForEvent('page').catch(() => null); // not a page; use download event
  const downloadPromise = A.page.waitForEvent('download', { timeout: 5000 });
  await A.page.click('#export-form button[type="submit"]');
  const download = await downloadPromise;
  assert(/caja-fuerte-backup-.*\.cfb/.test(download.suggestedFilename()), 'EXPORT', `Backup file downloaded (${download.suggestedFilename()})`);
  const dlPath = await download.path();
  const backupText = fs.readFileSync(dlPath, 'utf8');
  fs.writeFileSync(backupFile, backupText);
  assert(backupText.startsWith('CFB1.'), 'EXPORT', 'Backup content is a CFB1 envelope (encrypted)');
  assert(!/github\.com|example\.org|AlphaLink|BetaLink/.test(backupText), 'EXPORT', 'Backup ciphertext leaks no plaintext url/title');
  await A.ctx.close();
  fs.rmSync(A.dir, { recursive: true, force: true });

  // ---- Profile B: FRESH install, new master, RESTORE ----
  const B = await launch('.test-profile-bkpB');
  await onboard(B.page, 'BrandNewMaster999');
  const before = (await B.page.$$('.link-item')).length;
  assert(before === 0, 'RESTORE', 'Fresh vault starts empty');

  // wrong passphrase first
  await B.page.click('#menu-btn');
  await B.page.click('#header-menu [data-menu="import-backup"]');
  await B.page.waitForSelector('#import-backup-modal:not(.hidden)', { timeout: 3000 });
  await B.page.setInputFiles('#import-file', backupFile);
  await B.page.fill('#import-pass', 'wrongpass');
  await B.page.click('#import-backup-form button[type="submit"]');
  await sleep(400);
  const errShown = await B.page.$eval('#import-backup-error', e => !e.classList.contains('hidden'));
  assert(errShown, 'RESTORE', 'Wrong backup passphrase is rejected');

  // correct passphrase
  await B.page.fill('#import-pass', BACKUP_PASS);
  await B.page.click('#import-backup-form button[type="submit"]');
  await B.page.waitForFunction(() => [...document.querySelectorAll('.link-item-title')].some(e => e.textContent.trim() === 'AlphaLink'), { timeout: 6000 });
  const titles = await B.page.$$eval('.link-item-title', els => els.map(e => e.textContent.trim()));
  assert(titles.includes('AlphaLink') && titles.includes('BetaLink'), 'RESTORE', `Both links restored on fresh install (${titles.join(', ')})`);

  // restored links actually open with the right URL (decryptable under new master)
  const st = await B.page.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ action: 'getState' }, res)));
  const alpha = (st.links || []).find(l => l.title === 'AlphaLink');
  const op = await B.page.evaluate((id) => new Promise(res => chrome.runtime.sendMessage({ action: 'openLink', id }, res)), Number(alpha.id));
  assert(op && op.success && op.url === 'https://github.com', 'RESTORE', 'Restored link opens with correct URL under the new master key');

  await B.ctx.close();
  fs.rmSync(B.dir, { recursive: true, force: true });

  console.log(`\n=== PASSED: ${passed}  FAILED: ${failed}  TOTAL: ${passed + failed} ===\n`);
}

run()
  .catch((err) => { failed++; console.error('\nFATAL:', err.message); })
  .finally(() => {
    try { fs.rmSync(backupFile, { force: true }); } catch {}
    process.exit(failed > 0 ? 1 : 0);
  });
