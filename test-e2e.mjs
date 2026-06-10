/**
 * Caja Fuerte v2 - End-to-end tests (Playwright + Chromium)
 *
 * Loads the PACKAGED extension from ./dist as an unpacked MV3 extension and
 * drives the real popup through the v2 flows:
 *   onboarding (create master + decoy) -> add link -> row actions / cipher badge
 *   -> time-lock rendering -> self-destruct (maxOpens) -> DECOY unlock isolation
 *   -> encrypted share + import round-trip -> i18n default (English).
 * Captures page + service-worker console/runtime errors and fails on any.
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = path.join(__dirname, 'dist');

let context, page;
let passed = 0, failed = 0;
const results = [];
const pageErrors = [];

function log(phase, status, msg) {
  const icon = status === 'PASS' ? '✓' : status === 'FAIL' ? '✗' : '→';
  console.log(`  ${icon} [${status}] ${phase}: ${msg}`);
  results.push({ phase, status, message: msg });
}
function assert(cond, phase, msg) { if (cond) { passed++; log(phase, 'PASS', msg); } else { failed++; log(phase, 'FAIL', msg); } }
async function shot(name) {
  const dir = path.join(__dirname, 'screenshots');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function titles() {
  return page.$$eval('.link-item .link-item-title', els => els.map(e => e.textContent.trim()));
}
async function rowCount() { return (await page.$$('.link-item')).length; }

const MASTER = 'MasterClave123';
const DECOY = 'DecoyClave456';

async function run() {
  console.log('\n=== CAJA FUERTE v2 E2E (dist/) ===\n');

  const userDataDir = path.join(__dirname, '.test-profile');
  fs.rmSync(userDataDir, { recursive: true, force: true });

  context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 460, height: 720 },
    locale: 'en-US',
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run', '--no-default-browser-check',
      '--lang=en-US', // force chrome.i18n UI locale so functional assertions are deterministic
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

  // ---- 1) Onboarding (fresh install) ----
  // Step detection uses the progress PIPS (locale-independent), not text.
  console.log('[1] Onboarding...');
  const waitObStep = (n) => page.waitForFunction((n) => {
    const pips = [...document.querySelectorAll('.cf-ob-dots .cf-ob-pip')];
    return (pips.findIndex(p => p.classList.contains('cf-ob-active')) + 1) === n;
  }, n, { timeout: 8000 });
  async function fillObInputs(v) {
    const ins = await page.$$('.cf-ob-overlay .cf-ob-field input');
    await ins[0].fill(v); await ins[1].fill(v);
  }
  await page.waitForSelector('.cf-ob-overlay', { timeout: 6000 });
  assert(true, 'ONBOARD', 'First-run onboarding overlay shown');
  await shot('v2-01-onboarding');
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');         // step1 -> 2
  await waitObStep(2);
  await fillObInputs(MASTER);
  // v3: live strength meter under the master-password input
  const obScore = Number(await page.getAttribute('.cf-ob-overlay .strength-meter', 'data-score').catch(() => '-1'));
  assert(obScore >= 3, 'STRENGTH', `Onboarding strength meter scored the master password (${obScore}/4)`);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');         // create real slot -> step3
  await waitObStep(3);
  await fillObInputs(DECOY);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');         // set decoy -> step4
  await waitObStep(4);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');         // tour -> step5
  await waitObStep(5);
  await page.click('.cf-ob-overlay .cf-ob-btn-primary');         // finish
  await page.waitForFunction(() => !document.querySelector('.cf-ob-overlay'), { timeout: 5000 });
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  assert(true, 'ONBOARD', 'Finished onboarding -> unlocked (real slot)');
  assert((await rowCount()) === 0, 'ONBOARD', 'Real vault starts empty');

  // ---- 2) Add a link + cipher badge + row actions ----
  console.log('[2] Add link + row actions...');
  async function addLink({ url, title, cipher = 'none', maxopens, unlockat }) {
    await page.click('#add-btn');
    await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
    await page.fill('#link-url', url);
    await page.fill('#link-title', title);
    await page.selectOption('#cipher-select', cipher);
    if (maxopens != null) await page.fill('#link-maxopens', String(maxopens));
    // type=date inputs: set .value directly (what a native date-picker does);
    // Playwright fill() on date inputs is unreliable.
    if (unlockat != null) await page.$eval('#link-unlockat', (el, v) => { el.value = v; }, unlockat);
    await page.click('#add-link-form button[type="submit"]');
  }
  const before = await rowCount();
  await addLink({ url: 'https://github.com', title: 'GitHub', cipher: 'caesar' });
  await page.waitForFunction((n) => document.querySelectorAll('.link-item').length === n + 1, before, { timeout: 5000 });
  assert((await titles()).includes('GitHub'), 'ADD', 'GitHub link added');
  const badgeText = await page.$eval('.link-item .cipher-badge', e => e.textContent.trim());
  assert(badgeText === 'CES', 'UX', `Cipher badge is text token "CES" (was emoji)`);
  const shownUrl = await page.$eval('.link-item .link-item-url', e => e.textContent.trim());
  assert(shownUrl !== 'https://github.com' && /KWWSV/i.test(shownUrl), 'CIPHER', `URL shown obfuscated (${shownUrl})`);
  // hover -> action buttons present
  await page.hover('.link-item');
  const acts = await page.$$eval('.link-item [data-act]', els => els.map(e => e.dataset.act));
  assert(acts.includes('open') && acts.includes('copy') && acts.includes('share'), 'UX', `Row action buttons present: ${acts.join(',')}`);
  // rows are focusable controls
  const role = await page.$eval('.link-item', e => e.getAttribute('role'));
  const tabindex = await page.$eval('.link-item', e => e.getAttribute('tabindex'));
  assert(role === 'button' && tabindex === '0', 'A11Y', `Row is role=button tabindex=0`);
  assert((await page.$$('.link-item .link-avatar')).length >= 1, 'UX', 'Colored letter avatar rendered on each row');
  assert(await page.$('#addpage-btn') !== null, 'UX', 'Add-current-page button present in header');
  // Popup fills its height (tall panel), not shrunk to content.
  const bodyH = await page.evaluate(() => Math.round(document.body.getBoundingClientRect().height));
  assert(bodyH >= 560, 'LAYOUT', `Popup uses full height (${bodyH}px)`);
  await shot('v2-02-link-actions');

  // ---- 2c) v3: notes, passwords, generator, filters, tags, theme ----
  console.log('[2c] v3 multi-type: note...');
  // Add a NOTE with tags
  await page.click('#add-btn');
  await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
  await page.click('#entry-type-select [data-type="note"]');
  await page.fill('#link-title', 'Wifi codes');
  await page.fill('#entry-body', 'Home: hunter2-wifi\nOffice: corp-guest-99');
  await page.fill('#entry-tags', 'home, secrets');
  await page.click('#add-link-form button[type="submit"]');
  await page.waitForFunction(() => [...document.querySelectorAll('.link-item-title')].some(e => e.textContent.trim() === 'Wifi codes'), { timeout: 5000 });
  assert(true, 'NOTE', 'Note saved and listed');
  const noteRow = page.locator('.link-item', { hasText: 'Wifi codes' });
  const noteSub = (await noteRow.locator('.link-item-url').textContent()).trim();
  assert(/Home: hunter2-wifi/.test(noteSub), 'NOTE', `Note row shows first line (${noteSub})`);
  assert((await noteRow.locator('.cipher-badge').count()) === 0, 'NOTE', 'Note row has no cipher badge');

  console.log('[2c] v3 multi-type: password + generator...');
  await page.click('#add-btn');
  await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
  await page.click('#entry-type-select [data-type="password"]');
  await page.fill('#link-title', 'Bank login');
  await page.fill('#entry-username', 'jose@example.com');
  await page.click('#secret-generate-btn');
  const generated = await page.inputValue('#entry-secret');
  assert(generated.length >= 16, 'GENERATOR', `Generated a ${generated.length}-char password`);
  assert(/[a-z]/.test(generated) && /[A-Z]/.test(generated) && /[0-9]/.test(generated), 'GENERATOR', 'Generated password mixes character classes');
  await page.fill('#entry-tags', 'bank');
  await page.click('#add-link-form button[type="submit"]');
  await page.waitForFunction(() => [...document.querySelectorAll('.link-item-title')].some(e => e.textContent.trim() === 'Bank login'), { timeout: 5000 });
  const passRow = page.locator('.link-item', { hasText: 'Bank login' });
  const passSub = (await passRow.locator('.link-item-url').textContent()).trim();
  assert(passSub.includes('••••') && !passSub.includes(generated), 'PASSWORD', `List shows mask, never the secret (${passSub})`);
  // copy the secret -> auto-clear toast
  await passRow.hover();
  await passRow.locator('[data-act="copy"]').click();
  await page.waitForSelector('.toast', { timeout: 3000 });
  const toastText = (await page.locator('.toast').last().textContent()).trim();
  assert(/30\s?s/.test(toastText), 'CLIPBOARD', `Secret copy announces the 30s auto-clear (${toastText})`);

  console.log('[2c] v3 multi-type: filters + tags...');
  await page.click('#type-filters [data-type="note"]');
  await sleep(200);
  let visTitles = await titles();
  assert(visTitles.length === 1 && visTitles[0] === 'Wifi codes', 'FILTER', `Notes filter shows only the note (${visTitles.join(',')})`);
  await page.click('#type-filters [data-type="password"]');
  await sleep(200);
  visTitles = await titles();
  assert(visTitles.length === 1 && visTitles[0] === 'Bank login', 'FILTER', `Passwords filter shows only the password (${visTitles.join(',')})`);
  await page.click('#type-filters [data-type=""]');
  await sleep(200);
  // tag chips render from decrypted entries; clicking #bank filters
  await page.waitForSelector('#tag-filters:not(.hidden)', { timeout: 3000 });
  await page.click('#tag-filters [data-tag="bank"]');
  await sleep(200);
  visTitles = await titles();
  assert(visTitles.length === 1 && visTitles[0] === 'Bank login', 'TAGS', `Tag chip #bank filters the list (${visTitles.join(',')})`);
  await page.click('#tag-filters [data-tag="bank"]'); // toggle off
  await sleep(200);
  // search matches the note BODY but never a password's secret
  await page.fill('#search-input', 'corp-guest');
  await sleep(250);
  visTitles = await titles();
  assert(visTitles.includes('Wifi codes'), 'SEARCH', 'Search matches the note body');
  await page.fill('#search-input', generated.slice(0, 6));
  await sleep(250);
  visTitles = await titles();
  assert(!visTitles.includes('Bank login'), 'SEARCH', 'Search never matches a stored secret');
  await page.fill('#search-input', '');
  await sleep(200);

  console.log('[2c] v3 theme toggle...');
  const themeBefore = await page.getAttribute('html', 'data-theme');
  await page.click('#menu-btn');
  await page.waitForSelector('#header-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#header-menu [data-menu="theme"]');
  await sleep(200);
  const themeAfter = await page.getAttribute('html', 'data-theme');
  assert(themeBefore !== themeAfter && themeAfter === 'light', 'THEME', `Theme cycled auto -> light (${themeAfter})`);
  const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert(bgLight === 'rgb(255, 255, 255)', 'THEME', `Light palette applied (${bgLight})`);
  await page.click('#menu-btn');
  await page.waitForSelector('#header-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#header-menu [data-menu="theme"]'); // -> dark
  await sleep(200);
  assert((await page.getAttribute('html', 'data-theme')) === 'dark', 'THEME', 'Theme cycled light -> dark');
  // back to auto for the rest of the suite
  await page.click('#menu-btn');
  await page.waitForSelector('#header-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#header-menu [data-menu="theme"]');
  await sleep(200);
  await shot('v3-01-multitype');

  // clean up the v3 rows so later sections (decoy/i18n) keep their expectations
  for (const name of ['Wifi codes', 'Bank login']) {
    const row = page.locator('.link-item', { hasText: name });
    await row.click({ button: 'right' });
    await page.waitForSelector('#context-menu:not(.hidden)', { timeout: 3000 });
    page.once('dialog', d => d.accept());
    await page.click('#context-menu [data-action="delete"]');
    await sleep(300);
  }
  assert(!(await titles()).some(t2 => t2 === 'Wifi codes' || t2 === 'Bank login'), 'CLEANUP', 'v3 sample entries removed');

  // ---- 3) Encrypted share + import round-trip (UI) ----
  console.log('[3] Share + import round-trip...');
  await page.hover('.link-item');
  await page.click('.link-item [data-act="share"]');
  await page.waitForSelector('.cf-share-overlay', { timeout: 4000 });
  const passphrase = await page.$eval('.cf-share-overlay .cf-share-input', e => e.value);
  assert(passphrase && passphrase.length > 0, 'SHARE', 'Passphrase pre-generated');
  await page.click('.cf-share-overlay .cf-share-btn-block'); // Generate code
  await page.waitForFunction(() => { const t = document.querySelector('.cf-share-token'); return t && /^CF1\./.test(t.value || ''); }, { timeout: 5000 });
  const token = await page.$eval('.cf-share-token', e => e.value);
  assert(/^CF1\./.test(token), 'SHARE', 'Token starts with CF1.');
  const qrW = await page.$eval('.cf-share-qr-wrap canvas', c => c.width);
  assert(qrW > 0, 'SHARE', `QR canvas rendered (${qrW}px)`);
  await shot('v2-03-share');
  await page.keyboard.press('Escape'); // close share dialog
  await sleep(200);
  // import via header menu
  await page.click('#menu-btn');
  await page.waitForSelector('#header-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#header-menu [data-menu="import"]');
  await page.waitForSelector('.cf-share-overlay', { timeout: 4000 });
  await page.fill('.cf-share-overlay .cf-share-textarea', token);
  await page.fill('.cf-share-overlay .cf-share-input', passphrase);
  await page.click('.cf-share-overlay .cf-share-btn-block'); // Decode
  await page.waitForSelector('.cf-share-preview:not(.cf-share-hidden)', { timeout: 5000 });
  const previewUrl = await page.$eval('.cf-share-preview-url', e => e.textContent.trim());
  assert(previewUrl === 'https://github.com', 'IMPORT', `Decoded preview url matches (${previewUrl})`);
  await page.keyboard.press('Escape');
  await sleep(200);
  assert(true, 'IMPORT', 'Import decoded the CF1 token with the passphrase');

  // ---- 4) Time-lock rendering ----
  console.log('[4] Time-lock...');
  await addLink({ url: 'https://example.com/future', title: 'FutureDoc', unlockat: '2031-01-01' });
  await sleep(600);
  const lockedRowText = await page.$$eval('.link-item', els => els.map(e => e.textContent));
  const hasLocked = lockedRowText.some(t => /Locked until/i.test(t));
  assert(hasLocked, 'TIMELOCK', 'A row renders as "Locked until <date>"');
  // locked row has no action buttons
  const lockedHasActions = await page.$$eval('.link-item', els => {
    const row = els.find(e => /Locked until/i.test(e.textContent));
    return row ? row.querySelectorAll('[data-act]').length : -1;
  });
  assert(lockedHasActions === 0, 'TIMELOCK', 'Time-locked row exposes no open/copy actions');
  await shot('v2-04-timelock');

  // ---- 4b) Editing a time-locked entry must NOT wipe its content ----
  // Regression: the edit modal opens empty for a locked stub; saving it used to
  // overwrite title/body/tags with the empty form. Now content fields are
  // disabled and only the policy dates/limits are sent.
  console.log('[4b] Locked-entry edit preserves content...');
  await page.locator('.link-item.locked').first().click({ button: 'right' });
  await page.waitForSelector('#context-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#context-menu [data-action="edit"]');
  await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
  const urlDisabled = await page.$eval('#link-url', el => el.disabled);
  const titleDisabled = await page.$eval('#link-title', el => el.disabled);
  assert(urlDisabled && titleDisabled, 'LOCKEDIT', 'Content fields are disabled while time-locked');
  // Policy-only save (nothing changed) -> must stay locked, nothing wiped.
  await page.click('#add-link-form button[type="submit"]');
  await page.waitForFunction(() => document.getElementById('add-form-modal').classList.contains('hidden'), { timeout: 3000 });
  await sleep(300);
  const stillLocked = await page.$$eval('.link-item', els => els.some(e => /Locked until/i.test(e.textContent)));
  assert(stillLocked, 'LOCKEDIT', 'Entry stays locked after a policy-only save');
  // Clear the unlock date -> the entry unlocks with its original content intact.
  await page.locator('.link-item.locked').first().click({ button: 'right' });
  await page.waitForSelector('#context-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#context-menu [data-action="edit"]');
  await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
  await page.$eval('#link-unlockat', el => { el.value = ''; });
  await page.click('#add-link-form button[type="submit"]');
  await page.waitForFunction(
    () => [...document.querySelectorAll('.link-item-title')].some(e => e.textContent.trim() === 'FutureDoc'),
    { timeout: 5000 }
  );
  assert(true, 'LOCKEDIT', 'Unlocked entry kept its original title (content not wiped)');
  // The stored URL must also have survived (edit form prefills it).
  await page.locator('.link-item', { hasText: 'FutureDoc' }).first().click({ button: 'right' });
  await page.waitForSelector('#context-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#context-menu [data-action="edit"]');
  await page.waitForSelector('#add-form-modal:not(.hidden)', { timeout: 3000 });
  const fdUrl = await page.$eval('#link-url', el => el.value);
  assert(fdUrl === 'https://example.com/future', 'LOCKEDIT', `URL intact after locked edit (${fdUrl})`);
  // Re-lock it so the downstream decoy sections see the original state.
  await page.$eval('#link-unlockat', el => { el.value = '2031-01-01'; });
  await page.click('#add-link-form button[type="submit"]');
  await page.waitForFunction(() => document.getElementById('add-form-modal').classList.contains('hidden'), { timeout: 3000 });
  await sleep(300);
  assert(await page.$$eval('.link-item', els => els.some(e => /Locked until/i.test(e.textContent))),
    'LOCKEDIT', 'Entry re-locked for the remaining sections');

  // ---- 5) Self-destruct (maxOpens = 1) ----
  console.log('[5] Self-destruct (maxOpens)...');
  await addLink({ url: 'https://example.com/burn', title: 'BurnAfter', maxopens: 1 });
  await page.waitForFunction(() => [...document.querySelectorAll('.link-item-title')].some(e => e.textContent.trim() === 'BurnAfter'), { timeout: 5000 });
  // open it once (counts as an open) via its row open action
  const burnRow = page.locator('.link-item', { hasText: 'BurnAfter' });
  await burnRow.hover();
  await burnRow.locator('[data-act="open"]').click();
  await sleep(500);
  // reload popup -> getState runs the sweep -> BurnAfter (openCount>=maxOpens) is gone
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 }).catch(() => {});
  await sleep(400);
  assert(!(await titles()).includes('BurnAfter'), 'SELFDESTRUCT', 'maxOpens=1 link removed after one open + sweep');

  // ---- 6) DECOY unlock isolation (the headline feature) ----
  console.log('[6] Decoy unlock isolation...');
  const realTitles = await titles();
  await page.click('#lock-btn');
  await page.waitForFunction(() => { const s = document.getElementById('locked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  // unlock with the DECOY password
  await page.fill('#password-input', DECOY);
  await page.click('#unlock-form button[type="submit"]');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 6000 });
  await sleep(400);
  const decoyTitles = await titles();
  assert(decoyTitles.length >= 1, 'DECOY', `Decoy slot shows seeded links (${decoyTitles.length})`);
  assert(!decoyTitles.includes('GitHub'), 'DECOY', 'Decoy slot does NOT contain the real "GitHub" link');
  assert(!decoyTitles.includes('FutureDoc'), 'DECOY', 'Decoy slot does NOT contain the real time-locked link');
  await shot('v2-05-decoy');
  // back to the REAL slot
  await page.click('#lock-btn');
  await page.waitForFunction(() => { const s = document.getElementById('locked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  await page.fill('#password-input', MASTER);
  await page.click('#unlock-form button[type="submit"]');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 6000 });
  await sleep(400);
  assert((await titles()).includes('GitHub'), 'DECOY', 'Real password re-reveals the real "GitHub" link');

  // ---- 6b) Custom decoy ("fake") links via the Decoy dialog ----
  console.log('[6b] Custom decoy links...');
  const DECOY2 = 'DecoyDos789';
  await page.click('#menu-btn');
  await page.waitForSelector('#header-menu:not(.hidden)', { timeout: 3000 });
  await page.click('#header-menu [data-menu="decoy"]');
  await page.waitForSelector('#decoy-modal:not(.hidden)', { timeout: 3000 });
  await page.fill('#decoy-current', MASTER);
  await page.fill('#decoy-new', DECOY2);
  await page.fill('#decoy-confirm', DECOY2);
  const dUrls = await page.$$('#decoy-links .decoy-url');
  const dTitles = await page.$$('#decoy-links .decoy-title');
  await dUrls[0].fill('https://recipes.example.com'); await dTitles[0].fill('Recipes');
  await dUrls[1].fill('https://weather.example.com'); await dTitles[1].fill('Weather');
  await shot('v2-06-decoy-links');
  await page.click('#decoy-form button[type="submit"]');
  await page.waitForFunction(() => document.getElementById('decoy-modal').classList.contains('hidden'), { timeout: 6000 });
  assert(true, 'DECOY-CUSTOM', 'Decoy password + custom fake links saved');
  await page.click('#lock-btn');
  await page.waitForFunction(() => { const s = document.getElementById('locked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  await page.fill('#password-input', DECOY2);
  await page.click('#unlock-form button[type="submit"]');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 6000 });
  await sleep(400);
  const ct = await titles();
  assert(ct.includes('Recipes') && ct.includes('Weather'), 'DECOY-CUSTOM', `Custom decoy links shown (${ct.join(', ')})`);
  assert(!ct.includes('GitHub') && !ct.includes('Wikipedia'), 'DECOY-CUSTOM', 'Custom links replaced defaults and hide the real vault');
  // back to the real slot
  await page.click('#lock-btn');
  await page.waitForFunction(() => { const s = document.getElementById('locked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 5000 });
  await page.fill('#password-input', MASTER);
  await page.click('#unlock-form button[type="submit"]');
  await page.waitForFunction(() => { const s = document.getElementById('unlocked-screen'); return s && !s.classList.contains('hidden'); }, { timeout: 6000 });
  await sleep(300);

  // ---- 7) i18n default (English) ----
  console.log('[7] i18n default locale...');
  const addBtnText = await page.$eval('#add-btn', e => e.textContent.trim());
  assert(/add link/i.test(addBtnText), 'I18N', `English string resolved via chrome.i18n ("${addBtnText}")`);

  // ---- 8) No runtime errors ----
  console.log('[8] Runtime errors...');
  await sleep(300);
  if (pageErrors.length) pageErrors.forEach(e => console.log('   ' + e));
  assert(pageErrors.length === 0, 'NO-ERRORS', `Captured errors: ${pageErrors.length}`);

  // ---- 9) Open-in-tab (full-height view). NOTE: closes the popup page. ----
  console.log('[9] Open in tab...');
  const tabPromise = context.waitForEvent('page');
  await page.click('#expand-btn').catch(() => {}); // also calls window.close() on the popup
  const tab = await tabPromise;
  await tab.waitForLoadState('domcontentloaded');
  assert(/view=tab/.test(tab.url()), 'TABVIEW', 'Expand opens the vault in a full browser tab');
  const tabClass = await tab.evaluate(() => document.body.classList.contains('tab-view')).catch(() => false);
  assert(tabClass, 'TABVIEW', 'Tab view applies the full-height layout');

  console.log(`\n=== PASSED: ${passed}  FAILED: ${failed}  TOTAL: ${passed + failed} ===\n`);
}

// Separate, minimal context to PROVE locale switching: launch Chrome in Spanish
// and confirm chrome.i18n resolves the Spanish translations (not English).
async function runI18nLocaleCheck() {
  console.log('[i18n] Spanish-locale check...');
  const dir = path.join(__dirname, '.test-profile-es');
  fs.rmSync(dir, { recursive: true, force: true });
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(dir, {
      headless: false, viewport: { width: 420, height: 640 }, locale: 'es-ES',
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`,
        '--no-first-run', '--no-default-browser-check', '--lang=es'],
    });
    let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 10000 }).catch(() => null);
    const id = sw ? sw.url().split('/')[2] : null;
    const p = await ctx.newPage();
    await p.goto(`chrome-extension://${id}/ui/popup.html`, { waitUntil: 'domcontentloaded' });
    await sleep(500);
    const msgs = await p.evaluate(() => ({
      ui: chrome.i18n.getUILanguage(),
      unlock: chrome.i18n.getMessage('unlockButton'),
      add: chrome.i18n.getMessage('addLinkButton'),
    }));
    assert(/^es/i.test(msgs.ui), 'I18N-ES', `UI language is Spanish (${msgs.ui})`);
    assert(msgs.unlock && msgs.unlock !== 'Unlock', 'I18N-ES', `unlockButton localized to "${msgs.unlock}"`);
    assert(msgs.add && msgs.add !== 'Add link', 'I18N-ES', `addLinkButton localized to "${msgs.add}"`);
  } finally {
    if (ctx) { try { await ctx.close(); } catch {} }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

run()
  .then(runI18nLocaleCheck)
  .catch(async (err) => { failed++; console.error('\nFATAL:', err.message); if (err.stack) console.error(err.stack.split('\n').slice(0, 6).join('\n')); if (page) { try { await shot('v2-error'); } catch {} } })
  .finally(async () => {
    if (context) { try { await context.close(); } catch {} }
    console.log(JSON.stringify({ passed, failed, total: passed + failed, errors: pageErrors }, null, 2));
    process.exit(failed > 0 ? 1 : 0);
  });
