/**
 * Genera iconos PNG desde los SVG para la extensión
 * Chrome no acepta SVG como icono de extensión
 */
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.join(__dirname, 'ui', 'icons');
const SIZES = [16, 32, 48, 128];

const svgContent = readFileSync(path.join(ICONS_DIR, 'lock-icon.svg'), 'utf-8');

async function generateIcon(size) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  // Set viewport to size + some padding
  await page.setViewportSize({ width: size + 4, height: size + 4 });
  
  // Render SVG at specific size
  const html = `<!DOCTYPE html>
<html>
<head><style>
  html, body { margin: 0; padding: 0; background: transparent; }
  .icon-container { width: ${size}px; height: ${size}px; display: flex; align-items: center; justify-content: center; background: #1a1a2e; border-radius: 3px; }
  svg { width: ${Math.floor(size * 0.65)}px; height: ${Math.floor(size * 0.65)}px; color: #58a6ff; }
</style></head>
<body>
  <div class="icon-container">
    ${svgContent}
  </div>
</body></html>`;
  
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.waitForTimeout(100);
  
  // Take screenshot of just the icon container
  const element = await page.$('.icon-container');
  const outPath = path.join(ICONS_DIR, `lock-icon-${size}.png`);
  await element.screenshot({ path: outPath, omitBackground: false });
  
  console.log(`  Generated: ui/icons/lock-icon-${size}.png`);
  await browser.close();
}

async function main() {
  console.log('Generando iconos PNG...');
  for (const size of SIZES) {
    await generateIcon(size);
  }
  console.log('Listo!');
}

main().catch(console.error);
