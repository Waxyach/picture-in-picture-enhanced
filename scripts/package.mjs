import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const releaseDir = resolve(rootDir, 'release');
const chromiumDir = resolve(releaseDir, 'chromium');
const firefoxDir = resolve(releaseDir, 'firefox');

if (!existsSync(distDir)) {
  console.error('[PiP Enhanced] dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

const baseManifest = JSON.parse(
  readFileSync(resolve(distDir, 'manifest.json'), 'utf8'),
);

if (existsSync(releaseDir)) {
  rmSync(releaseDir, { recursive: true, force: true });
}
mkdirSync(chromiumDir, { recursive: true });
mkdirSync(firefoxDir, { recursive: true });

// 1. Chromium target (clean MV3 without Firefox-only keys)
cpSync(distDir, chromiumDir, { recursive: true });
const chromiumManifest = structuredClone(baseManifest);
delete chromiumManifest.browser_specific_settings;
if (chromiumManifest.background) {
  delete chromiumManifest.background.scripts;
}
writeFileSync(
  resolve(chromiumDir, 'manifest.json'),
  `${JSON.stringify(chromiumManifest, null, 2)}\n`,
  'utf8',
);

// 2. Firefox 151+ target (MV3 with gecko settings & background.scripts)
cpSync(distDir, firefoxDir, { recursive: true });
const firefoxManifest = structuredClone(baseManifest);
if (firefoxManifest.background) {
  delete firefoxManifest.background.service_worker;
}
writeFileSync(
  resolve(firefoxDir, 'manifest.json'),
  `${JSON.stringify(firefoxManifest, null, 2)}\n`,
  'utf8',
);

console.log('[PiP Enhanced] Packaged browser targets:');
console.log('  - release/chromium/');
console.log('  - release/firefox/');
