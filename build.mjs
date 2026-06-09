// Build script: sync the source into the Chrome (dist/) and Firefox
// (dist-firefox/) folders and (re)generate both store zips, so the packaged
// output never drifts from the source. Run with: npm run build
//
// The runtime code is identical for both browsers; only the manifest differs:
//   Chrome  -> manifest.json
//   Firefox -> manifest.firefox.json (copied in as manifest.json)
import {
  readdirSync, mkdirSync, rmSync, copyFileSync, existsSync, writeFileSync
} from 'node:fs';
import { join, dirname, extname } from 'node:path';
import AdmZip from 'adm-zip';

const ROOT = process.cwd();

const TARGETS = [
  { dir: 'dist', manifest: 'manifest.json', zip: 'caja-fuerte.zip' },
  { dir: 'dist-firefox', manifest: 'manifest.firefox.json', zip: 'caja-fuerte-firefox.zip' }
];

// What gets shipped, by top-level folder. Anything not listed here is excluded
// (node_modules, tests, store-assets, the deprecated ui/interaction.js, the
// .svg icon sources, etc.).
const COPY_RULES = [
  { dir: 'background', accept: (name) => extname(name) === '.js' },
  { dir: 'vault', accept: (name) => extname(name) === '.js' },
  {
    dir: 'ui',
    accept: (name) =>
      name !== 'interaction.js' &&
      ['.js', '.html', '.css', '.png'].includes(extname(name))
  },
  { dir: '_locales', accept: (name) => name === 'messages.json' }
];

function copyTree(srcDir, destDir, accept) {
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const src = join(srcDir, entry.name);
    const dest = join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(src, dest, accept);
    } else if (accept(entry.name)) {
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
    }
  }
}

let total = 0;
for (const target of TARGETS) {
  const outDir = join(ROOT, target.dir);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  // Manifest (renamed for Firefox).
  copyFileSync(join(ROOT, target.manifest), join(outDir, 'manifest.json'));

  // Source folders.
  for (const rule of COPY_RULES) {
    const srcDir = join(ROOT, rule.dir);
    if (existsSync(srcDir)) copyTree(srcDir, join(outDir, rule.dir), rule.accept);
  }

  // Re-zip. Entries are relative to the build folder (manifest.json at the
  // root), matching what the Chrome Web Store / AMO expect.
  const zip = new AdmZip();
  zip.addLocalFolder(outDir);
  const zipPath = join(ROOT, target.zip);
  zip.writeZip(zipPath);

  console.log(`✓ ${target.dir}/  ->  ${target.zip}`);
  total++;
}

console.log(`\nBuilt ${total} package(s).`);
