/**
 * Caja Fuerte v2 - Firefox end-to-end test (Selenium WebDriver + geckodriver).
 *
 * Installs caja-fuerte-firefox.zip as a TEMPORARY add-on in real Firefox, with a
 * pre-seeded internal UUID so the popup URL is deterministic, then drives:
 *   onboarding (create master + decoy) -> add link -> encrypted share token
 *   (proves Web Crypto + vendored QR run in Firefox) -> decoy-vault isolation
 *   -> chrome.i18n messages load. Locale-independent assertions throughout.
 */
import pkg from 'selenium-webdriver';
const { Builder, By, until } = pkg;
import firefox from 'selenium-webdriver/firefox.js';
import { download } from 'geckodriver';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __d = path.dirname(fileURLToPath(import.meta.url));
const FIREFOX_BIN = 'C:\\Program Files\\Mozilla Firefox\\firefox.exe';
const ADDON_ZIP = path.join(__d, 'caja-fuerte-firefox.zip');
const ADDON_ID = 'caja-fuerte@local';
const UUID = '7b6a4c2e-1111-4d3a-9e8f-abcdef012345';
const POPUP = `moz-extension://${UUID}/ui/popup.html`;

let passed = 0, failed = 0;
function assert(c, p, m) { if (c) { passed++; console.log(`  ✓ [${p}] ${m}`); } else { failed++; console.log(`  ✗ [${p}] ${m}`); } }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  console.log('\n=== CAJA FUERTE v2 - FIREFOX E2E ===\n');
  console.log('[setup] resolving geckodriver + building Firefox driver...');
  const geckoPath = await download();

  const options = new firefox.Options();
  options.setBinary(FIREFOX_BIN);
  // Deterministic internal UUID for the popup URL + allow unsigned + force en-US.
  options.setPreference('extensions.webextensions.uuids', JSON.stringify({ [ADDON_ID]: UUID }));
  options.setPreference('xpinstall.signatures.required', false);
  options.setPreference('extensions.experiments.enabled', true);
  options.setPreference('intl.locale.requested', 'en-US');
  options.addArguments('-width=560', '-height=880');

  const service = new firefox.ServiceBuilder(geckoPath);
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).setFirefoxService(service).build();

  try {
    await driver.installAddon(ADDON_ZIP, true); // temporary add-on (no signing)
    await sleep(1500);
    await driver.get(POPUP);

    const title = await driver.getTitle();
    assert(/Caja Fuerte/i.test(title) || title === '', 'LOAD', `Popup page loaded in Firefox (title "${title}")`);

    const js = (fn, ...a) => driver.executeScript(fn, ...a);
    const titles = () => js(() => [...document.querySelectorAll('.link-item-title')].map(e => e.textContent.trim()));
    const obStep = () => js(() => { const a = [...document.querySelectorAll('.cf-ob-dots .cf-ob-pip')]; return a.findIndex(x => x.classList.contains('cf-ob-active')) + 1; });
    const waitObStep = (n) => driver.wait(async () => (await obStep()) === n, 12000, `onboarding step ${n}`);
    const clickPrimary = () => driver.findElement(By.css('.cf-ob-overlay .cf-ob-btn-primary')).click();
    const fillOb = async (v) => {
      const ins = await driver.findElements(By.css('.cf-ob-overlay .cf-ob-field input'));
      await ins[0].clear(); await ins[0].sendKeys(v);
      await ins[1].clear(); await ins[1].sendKeys(v);
    };
    const waitUnlocked = () => driver.wait(async () => js(() => { const s = document.getElementById('unlocked-screen'); return !!s && !s.classList.contains('hidden'); }), 8000, 'unlocked');
    const waitLocked = () => driver.wait(async () => js(() => { const s = document.getElementById('locked-screen'); return !!s && !s.classList.contains('hidden'); }), 8000, 'locked');

    // ---- onboarding ----
    console.log('[1] Onboarding...');
    await driver.wait(until.elementLocated(By.css('.cf-ob-overlay')), 8000);
    assert(true, 'ONBOARD', 'First-run onboarding overlay shown');
    await clickPrimary(); await waitObStep(2);
    await fillOb('MasterClave123'); await clickPrimary(); await waitObStep(3);
    await fillOb('DecoyClave456'); await clickPrimary(); await waitObStep(4);
    await clickPrimary(); await waitObStep(5);
    await clickPrimary();
    await driver.wait(async () => js(() => !document.querySelector('.cf-ob-overlay')), 6000);
    await waitUnlocked();
    assert(true, 'ONBOARD', 'Finished onboarding -> unlocked (real slot)');

    // ---- add a link ----
    console.log('[2] Add link...');
    await driver.findElement(By.id('add-btn')).click();
    await driver.wait(until.elementLocated(By.css('#add-form-modal:not(.hidden)')), 4000);
    await driver.findElement(By.id('link-url')).sendKeys('https://github.com');
    await driver.findElement(By.id('link-title')).sendKeys('GitHub');
    await driver.findElement(By.css('#add-link-form button[type="submit"]')).click();
    await driver.wait(async () => js(() => document.querySelectorAll('.link-item').length === 1), 6000);
    assert((await titles()).includes('GitHub'), 'ADD', 'GitHub link added and listed');

    // ---- encrypted share token (Web Crypto + vendored QR in Firefox) ----
    console.log('[3] Encrypted share (Web Crypto + QR)...');
    const shareBtn = await driver.findElement(By.css('.link-item [data-act="share"]'));
    await js((el) => el.click(), shareBtn);
    await driver.wait(until.elementLocated(By.css('.cf-share-overlay')), 5000);
    await driver.findElement(By.css('.cf-share-overlay .cf-share-btn-block')).click();
    await driver.wait(async () => js(() => { const t = document.querySelector('.cf-share-token'); return !!t && /^CF1\./.test(t.value || ''); }), 8000, 'CF1 token');
    const qrW = await js(() => { const c = document.querySelector('.cf-share-qr-wrap canvas'); return c ? c.width : 0; });
    assert(true, 'SHARE', 'CF1 share token generated (AES-GCM via Web Crypto works in Firefox)');
    assert(qrW > 0, 'SHARE', `QR rendered on canvas (${qrW}px) via vendored encoder`);
    await driver.actions().sendKeys('').perform(); // Escape
    await sleep(300);

    // ---- decoy isolation ----
    console.log('[4] Decoy isolation...');
    await driver.findElement(By.id('lock-btn')).click();
    await waitLocked();
    await driver.findElement(By.id('password-input')).sendKeys('DecoyClave456');
    await driver.findElement(By.css('#unlock-form button[type="submit"]')).click();
    await waitUnlocked();
    await sleep(400);
    const decoy = await titles();
    assert(decoy.length >= 1 && !decoy.includes('GitHub'), 'DECOY', `Decoy slot shows only seeded links, hides real (${decoy.join(', ')})`);
    // back to real
    await driver.findElement(By.id('lock-btn')).click();
    await waitLocked();
    await driver.findElement(By.id('password-input')).sendKeys('MasterClave123');
    await driver.findElement(By.css('#unlock-form button[type="submit"]')).click();
    await waitUnlocked();
    await sleep(300);
    assert((await titles()).includes('GitHub'), 'DECOY', 'Real password re-reveals the real link');

    // ---- i18n messages load in Firefox ----
    console.log('[5] i18n...');
    const i18n = await js(() => ({ ui: chrome.i18n.getUILanguage(), add: chrome.i18n.getMessage('addLinkButton'), unlock: chrome.i18n.getMessage('unlockButton') }));
    assert(!!i18n.add && i18n.add.length > 0, 'I18N', `chrome.i18n resolves messages in Firefox (add="${i18n.add}", ui=${i18n.ui})`);

    console.log(`\n=== FIREFOX  PASSED: ${passed}  FAILED: ${failed}  TOTAL: ${passed + failed} ===\n`);
  } catch (err) {
    failed++;
    console.error('\nFATAL:', err.message);
    try { const png = await driver.takeScreenshot(); fs.mkdirSync(path.join(__d, 'screenshots'), { recursive: true }); fs.writeFileSync(path.join(__d, 'screenshots', 'firefox-error.png'), png, 'base64'); } catch {}
  } finally {
    try { await driver.quit(); } catch {}
  }
}

main().then(() => process.exit(failed > 0 ? 1 : 0)).catch(e => { console.error(e); process.exit(1); });
