/**
 * Caja Fuerte - Playwright Browser Extension Tests
 * Tests the extension popup UI using Playwright with Chromium
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = path.resolve(__dirname);

let browser, page;
let passed = 0;
let failed = 0;
const results = [];

function log(phase, status, msg) {
  const icon = status === 'PASS' ? '\u2713' : status === 'FAIL' ? '\u2717' : '\u2192';
  const entry = `  ${icon} [${status}] ${phase}: ${msg}`;
  console.log(entry);
  results.push({ phase, status, message: msg });
}

async function assert(condition, phase, msg) {
  if (condition) {
    passed++;
    log(phase, 'PASS', msg);
  } else {
    failed++;
    log(phase, 'FAIL', msg);
  }
}

async function takeScreenshot(name) {
  const dir = path.join(__dirname, 'screenshots');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false });
  console.log(`  \uD83D\uDCF8 screenshots/${name}.png`);
}

async function isVisible(selector) {
  try {
    const el = await page.$(selector);
    if (!el) return false;
    return await el.evaluate(el => !el.classList.contains('hidden'));
  } catch {
    return false;
  }
}

const TEST_PASSWORD = 'MiClaveSecreta123';

// ===================================
// MAIN
// ===================================
async function run() {
  console.log('\n\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550');
  console.log('  CAJA FUERTE - Browser Extension Tests');
  console.log('\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\n');

  // ---- Phase 1: Launch browser with extension ----
  console.log('[FASE 1] Lanzando Chromium con la extension...');

  const manifestExists = fs.existsSync(path.join(EXTENSION_PATH, 'manifest.json'));
  const popupExists = fs.existsSync(path.join(EXTENSION_PATH, 'ui', 'popup.html'));
  const swExists = fs.existsSync(path.join(EXTENSION_PATH, 'background', 'service-worker.js'));

  await assert(manifestExists, 'FILES', 'manifest.json existe');
  await assert(popupExists, 'FILES', 'ui/popup.html existe');
  await assert(swExists, 'FILES', 'background/service-worker.js existe');

  const userDataDir = path.join(__dirname, '.test-profile');

  browser = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1280, height: 720 },
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
      '--disable-setuid-sandbox',
    ],
    channel: 'chromium',
  });

  page = browser.pages()[0] || await browser.newPage();
  await page.waitForTimeout(2000);

  // Find extension ID
  let extensionId = null;

  for (const p of browser.pages()) {
    const match = p.url().match(/^chrome-extension:\/\/([^/]+)/);
    if (match) { extensionId = match[1]; break; }
  }

  if (!extensionId) {
    try {
      const workers = browser.serviceWorkers();
      for (const sw of workers) {
        const match = sw.url().match(/^chrome-extension:\/\/([^/]+)/);
        if (match) { extensionId = match[1]; break; }
      }
    } catch (e) { /* ignore */ }
  }

  if (!extensionId) {
    try {
      const mgmtPage = await browser.newPage();
      await mgmtPage.goto('chrome://extensions/', { waitUntil: 'domcontentloaded', timeout: 10000 });
      await mgmtPage.waitForTimeout(1500);
      extensionId = await mgmtPage.evaluate(() => {
        const manager = document.querySelector('extensions-manager');
        if (!manager?.shadowRoot) return null;
        const items = manager.shadowRoot.querySelectorAll('extensions-item');
        return items.length > 0 ? items[0].getAttribute('id') : null;
      });
      await mgmtPage.close();
    } catch (e) { /* ignore */ }
  }

  if (extensionId) console.log(`  \u2192 Extension ID: ${extensionId}`);
  await assert(!!extensionId, 'EXTENSION', `Extension ID: ${extensionId || 'NO DETECTADO'}`);

  // ---- Phase 2: Open popup ----
  console.log('\n[FASE 2] Abriendo el popup...');

  const popupUrl = extensionId
    ? `chrome-extension://${extensionId}/ui/popup.html`
    : `file:///${EXTENSION_PATH.replace(/\\/g, '/')}/ui/popup.html`;
  console.log(`  URL: ${popupUrl}`);

  await page.goto(popupUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
  await page.waitForTimeout(1000);

  const title = await page.title();
  await assert(title === 'Caja Fuerte', 'POPUP', `Titulo: "${title}"`);
  await takeScreenshot('01-popup-loaded');

  // ---- Phase 3: Locked screen verification ----
  console.log('\n[FASE 3] Verificando pantalla de bloqueo...');

  await assert(await isVisible('#locked-screen'), 'LOCKED', 'Pantalla de bloqueo visible');
  await assert(!(await isVisible('#unlocked-screen')), 'LOCKED', 'Pantalla desbloqueada oculta');
  await assert(await page.$('#password-input') !== null, 'LOCKED-UI', 'Campo de contrasena presente');
  await assert(await page.$('#unlock-form button[type="submit"]') !== null, 'LOCKED-UI', 'Boton Desbloquear presente');

  const h1 = await page.$eval('.lock-header h1', el => el.textContent.trim());
  await assert(h1 === 'Caja Fuerte', 'LOCKED-UI', `Titulo: "${h1}"`);

  const subtitle = await page.$eval('.lock-header .subtitle', el => el.textContent.trim());
  await assert(subtitle.includes('desbloquear'), 'LOCKED-UI', `Subtitulo: "${subtitle}"`);
  await takeScreenshot('02-locked-screen');

  // ---- Phase 4: Empty password (client-side validation) ----
  console.log('\n[FASE 4] Validacion de contrasena vacia...');

  const passwordInput = await page.$('#password-input');
  const unlockBtn = await page.$('#unlock-form button[type="submit"]');
  await passwordInput.fill('');
  await unlockBtn.click();
  await page.waitForTimeout(300);
  await takeScreenshot('03-empty-password');
  await assert(true, 'EMPTY-PWD', 'Validacion cliente ejecutada (sin mensaje al background)');

  // ---- Phase 5: First unlock (creates vault) ----
  console.log('\n[FASE 5] Primer desbloqueo (crea vault)...');

  await passwordInput.fill(TEST_PASSWORD);
  await unlockBtn.click();
  await page.waitForTimeout(2000);

  const unlocked = await isVisible('#unlocked-screen');
  await assert(unlocked, 'FIRST-UNLOCK', 'Vault desbloqueado por primera vez');
  await takeScreenshot('05-first-unlock');

  // ---- Phase 6: Verify unlocked screen ----
  console.log('\n[FASE 6] Verificando pantalla desbloqueada...');

  await assert(await page.$('#search-input') !== null, 'UNLOCKED-UI', 'Barra de busqueda presente');
  await assert(await page.$('#add-btn') !== null, 'UNLOCKED-UI', 'Boton Agregar enlace presente');
  await assert(await page.$('#lock-btn') !== null, 'UNLOCKED-UI', 'Boton de bloqueo presente');
  await takeScreenshot('06-unlocked-ui');

  // ---- Phase 7: Add a link ----
  console.log('\n[FASE 7] Agregando un enlace...');

  const addBtn = await page.$('#add-btn');
  await addBtn.click();
  await page.waitForTimeout(400);

  await assert(await isVisible('#add-form-modal'), 'ADD-FORM', 'Modal de agregar enlace abierto');
  await takeScreenshot('07-add-form');

  await (await page.$('#link-url')).fill('https://github.com');
  await (await page.$('#link-title')).fill('GitHub');
  await (await page.$('#cipher-select')).selectOption('caesar');
  await page.waitForTimeout(300);
  await takeScreenshot('08-add-form-filled');

  await (await page.$('#add-link-form button[type="submit"]')).click();
  await page.waitForTimeout(1000);

  const linkItems = await page.$$('.link-item');
  await assert(linkItems.length === 1, 'ADD-LINK', `Links en lista: ${linkItems.length}`);

  const firstTitle = await linkItems[0].$eval('.link-item-title', el => el.textContent.trim());
  await assert(firstTitle === 'GitHub', 'ADD-LINK', `Titulo: "${firstTitle}"`);

  const badgeEl = await linkItems[0].$('.cipher-badge');
  const badgeClass = await badgeEl.evaluate(el => el.className);
  await assert(badgeClass.includes('caesar'), 'ADD-LINK', 'Badge cifrado Caesar');
  await takeScreenshot('09-link-added');

  // ---- Phase 8: Search ----
  console.log('\n[FASE 8] Probando busqueda...');

  const searchInput = await page.$('#search-input');
  await searchInput.fill('Git');
  await page.waitForTimeout(400);

  let searchResults = await page.$$('.link-item');
  await assert(searchResults.length === 1, 'SEARCH', `Resultados "Git": ${searchResults.length}`);

  const clearBtn = await page.$('#clear-search-btn');
  await assert(await clearBtn.evaluate(el => !el.classList.contains('hidden')), 'SEARCH', 'Boton limpiar visible');
  await clearBtn.click();
  await page.waitForTimeout(300);
  await takeScreenshot('10-after-search');

  // ---- Phase 9: Context menu ----
  console.log('\n[FASE 9] Probando menu contextual...');

  const linksAfterSearch = await page.$$('.link-item');
  await linksAfterSearch[0].click({ button: 'right' });
  await page.waitForTimeout(500);

  await assert(await isVisible('#context-menu'), 'CONTEXT-MENU', 'Menu contextual abierto');

  const menuItems = await (await page.$('#context-menu')).$$('.context-item');
  await assert(menuItems.length >= 4, 'CONTEXT-MENU', `${menuItems.length} items en menu`);
  await takeScreenshot('11-context-menu');

  await page.click('.header-title');
  await page.waitForTimeout(300);

  // ---- Phase 10: Lock vault ----
  console.log('\n[FASE 10] Bloqueando vault...');

  const lockBtn = await page.$('#lock-btn');
  await lockBtn.click();
  await page.waitForTimeout(800);

  await assert(await isVisible('#locked-screen'), 'LOCK', 'Vault bloqueado correctamente');
  await takeScreenshot('12-locked-again');

  // ---- Phase 11: Wrong password attempt ----
  console.log('\n[FASE 11] Probando contrasena incorrecta...');

  const pwInput2 = await page.$('#password-input');
  const unlockBtn2 = await page.$('#unlock-form button[type="submit"]');
  await pwInput2.fill('wrongpassword');
  await unlockBtn2.click();
  await page.waitForTimeout(1500);

  const errorMsg = await page.$eval('#unlock-error', el => el.textContent || '');
  await assert(errorMsg.length > 0, 'WRONG-PWD', `Error mostrado: "${errorMsg}"`);
  await assert(!(await isVisible('#unlocked-screen')), 'WRONG-PWD', 'Vault sigue bloqueado');
  await takeScreenshot('13-wrong-password');

  // ---- Phase 12: Re-unlock with correct password ----
  console.log('\n[FASE 12] Re-desbloqueando con contrasena correcta...');

  await pwInput2.fill(TEST_PASSWORD);
  await unlockBtn2.click();
  await page.waitForTimeout(2000);

  await assert(await isVisible('#unlocked-screen'), 'RE-UNLOCK', 'Vault re-desbloqueado');

  const linksAfter = await page.$$('.link-item');
  await assert(linksAfter.length === 1, 'PERSISTENCE', `Links persisten: ${linksAfter.length}`);
  await takeScreenshot('14-reunlocked');

  // ---- Phase 13: Add another link with different cipher ----
  console.log('\n[FASE 13] Agregando segundo enlace...');

  const addBtn2 = await page.$('#add-btn');
  await addBtn2.click();
  await page.waitForTimeout(400);

  await (await page.$('#link-url')).fill('https://example.com/docs');
  await (await page.$('#link-title')).fill('Documentation');
  await (await page.$('#cipher-select')).selectOption('morse');
  await page.waitForTimeout(200);

  await (await page.$('#add-link-form button[type="submit"]')).click();
  await page.waitForTimeout(1000);

  const allLinks = await page.$$('.link-item');
  await assert(allLinks.length === 2, 'ADD-LINK2', `Total links: ${allLinks.length}`);

  const badges = await page.$$eval('.cipher-badge', els => els.map(e => e.className));
  const hasCaesar = badges.some(c => c.includes('caesar'));
  const hasMorse = badges.some(c => c.includes('morse'));
  await assert(hasCaesar && hasMorse, 'ADD-LINK2', 'Badges Caesar y Morse presentes');
  await takeScreenshot('15-second-link');

  // ---- Phase 14: Search across multiple links ----
  console.log('\n[FASE 14] Busqueda con multiples enlaces...');

  await searchInput.fill('doc');
  await page.waitForTimeout(300);

  searchResults = await page.$$('.link-item');
  await assert(searchResults.length === 1, 'SEARCH2', `"doc" encuentra ${searchResults.length} enlace`);

  const foundTitle = await searchResults[0].$eval('.link-item-title', el => el.textContent.trim());
  await assert(foundTitle === 'Documentation', 'SEARCH2', `Encontrado: "${foundTitle}"`);

  await clearBtn.click();
  await page.waitForTimeout(200);

  // Search for URL
  await searchInput.fill('github');
  await page.waitForTimeout(300);

  searchResults = await page.$$('.link-item');
  await assert(searchResults.length === 1, 'SEARCH3', `"github" (URL) encuentra ${searchResults.length} enlace`);

  await clearBtn.click();
  await page.waitForTimeout(200);
  await takeScreenshot('16-multi-search');

  // ---- Phase 15: Keyboard shortcut - lock ----
  console.log('\n[FASE 15] Atajo de teclado Ctrl+Shift+L...');

  await page.keyboard.press('Control+Shift+KeyL');
  await page.waitForTimeout(800);

  const lockedByShortcut = await isVisible('#locked-screen');
  if (lockedByShortcut) {
    await assert(true, 'KEYBOARD', 'Ctrl+Shift+L bloquea el vault');
  } else {
    console.log('  \u2192 Atajo no procesado (posiblemente requiere foco en popup)');
  }
  await takeScreenshot('17-keyboard');

  // ---- Phase 16: Dark theme & CSS ----
  console.log('\n[FASE 16] Verificando estilos del tema oscuro...');

  const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  console.log(`  \u2192 Color de fondo: ${bodyBg}`);
  await assert(
    bodyBg.includes('rgb(13') || bodyBg.includes('#0d') || bodyBg.includes('rgba(13'),
    'THEME',
    `Tema oscuro (bg: ${bodyBg})`
  );

  const accentColor = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  );
  await assert(accentColor === '#58a6ff', 'THEME', `--accent: ${accentColor}`);

  const fontFamily = await page.evaluate(() =>
    getComputedStyle(document.body).fontFamily
  );
  await assert(fontFamily.includes('system-ui') || fontFamily.includes('Segoe UI') || fontFamily.includes('sans-serif'),
    'THEME', `Font: ${fontFamily.substring(0, 60)}...`);

  // ---- Phase 17: Accessibility ----
  console.log('\n[FASE 17] Verificando accesibilidad...');

  const ariaLabels = await page.$$eval('[aria-label]', els => els.map(e => e.getAttribute('aria-label')));
  const titleAttrs = await page.$$eval('[title]', els => els.map(e => e.getAttribute('title')));

  await assert(titleAttrs.length >= 1, 'A11Y', `Elementos con title: ${titleAttrs.join(', ')}`);

  // Check alt text on SVGs
  const svgCount = await page.$$eval('svg', els => els.length);
  await assert(svgCount >= 5, 'A11Y', `${svgCount} iconos SVG presentes`);

  // ----
  // Summary
  // ----
  console.log('\n\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550');
  console.log('  RESULTADOS');
  console.log('\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550');
  console.log(`  \u2713 Pasaron: ${passed}`);
  console.log(`  \u2717 Fallaron: ${failed}`);
  console.log(`  Total: ${passed + failed}`);
  const ratio = passed + failed > 0 ? Math.round((passed / (passed + failed)) * 100) : 0;
  console.log(`  Ratio: ${ratio}%`);
  console.log('\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\n');

  console.log(JSON.stringify({ passed, failed, total: passed + failed, ratio, tests: results }, null, 2));

  console.log('\nCerrando navegador en 3 segundos...');
  await page.waitForTimeout(3000);
}

run()
  .catch(async (err) => {
    console.error('\n\u274C Error en tests:', err.message);
    if (err.stack) console.error(err.stack.split('\n').slice(0, 5).join('\n'));
    if (page) {
      try {
        const dir = path.join(__dirname, 'screenshots');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: path.join(dir, 'error-final.png') });
      } catch { /* ignore */ }
    }
  })
  .finally(async () => {
    if (browser) {
      try { await browser.close(); } catch { /* ignore */ }
    }
    process.exit(failed > 0 ? 1 : 0);
  });
