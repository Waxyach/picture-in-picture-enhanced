import { build } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const firefoxSrcDir = resolve(rootDir, 'src/firefox');
const modOutDir = resolve(distDir, 'pip-enhanced');
const prefOutDir = resolve(distDir, 'defaults/pref');
const isWatch = process.argv.includes('--watch');

const sharedResolve = {
  alias: {
    '@': resolve(rootDir, 'src'),
  },
};

const sharedEsbuild = {
  jsx: 'automatic',
  jsxImportSource: 'preact',
};

/**
 * Copies a text file ensuring Unix LF line endings (required by Firefox AutoConfig).
 */
function copyWithLF(srcPath, destPath) {
  const content = readFileSync(srcPath, 'utf8').replace(/\r\n/g, '\n');
  writeFileSync(destPath, content, 'utf8');
}

const fxAutoConfigOutDir = resolve(distDir, 'fx-autoconfig');

function copyFirefoxNativeFiles() {
  mkdirSync(modOutDir, { recursive: true });
  mkdirSync(prefOutDir, { recursive: true });
  mkdirSync(fxAutoConfigOutDir, { recursive: true });

  copyWithLF(
    resolve(firefoxSrcDir, 'config-prefs.js'),
    resolve(prefOutDir, 'pip-enhanced-prefs.js'),
  );
  copyWithLF(
    resolve(firefoxSrcDir, 'bootstrap.cfg'),
    resolve(distDir, 'pip-enhanced.cfg'),
  );
  const bootstrapSrc = readFileSync(resolve(firefoxSrcDir, 'bootstrap.cfg'), 'utf8').replace(
    /\r\n/g,
    '\n',
  );
  const ucHeader = [
    '// ==UserScript==',
    '// @name           Picture-in-Picture Enhanced',
    '// @description    Upgrades Firefox native Picture-in-Picture window with HUD, volume, SponsorBlock, and subtitles.',
    '// @onlyonce',
    '// ==/UserScript==',
    '',
  ].join('\n');
  writeFileSync(resolve(fxAutoConfigOutDir, 'pip-enhanced.uc.js'), ucHeader + bootstrapSrc, 'utf8');

  copyWithLF(
    resolve(firefoxSrcDir, 'actors/PipEnhancedParent.sys.mjs'),
    resolve(modOutDir, 'PipEnhancedParent.sys.mjs'),
  );
  copyWithLF(
    resolve(firefoxSrcDir, 'actors/PipEnhancedChild.sys.mjs'),
    resolve(modOutDir, 'PipEnhancedChild.sys.mjs'),
  );
  copyWithLF(
    resolve(firefoxSrcDir, 'player/native-pip.css'),
    resolve(modOutDir, 'native-pip.css'),
  );
}

async function run() {
  if (!isWatch && existsSync(distDir)) {
    rmSync(distDir, { recursive: true, force: true });
  }
  mkdirSync(distDir, { recursive: true });
  copyFirefoxNativeFiles();

  const watchOption = isWatch ? {} : null;

  // Compile Preact HUD + SponsorBlock + .ytt engine into a single IIFE subscript
  await build({
    configFile: false,
    root: rootDir,
    resolve: sharedResolve,
    esbuild: sharedEsbuild,
    publicDir: false,
    build: {
      outDir: modOutDir,
      emptyOutDir: false,
      sourcemap: isWatch ? 'inline' : false,
      watch: watchOption,
      lib: {
        entry: resolve(firefoxSrcDir, 'player/index.tsx'),
        name: 'PiPEnhancedNativePlayer',
        formats: ['iife'],
        fileName: () => 'player-bundle.js',
      },
    },
  });

  if (isWatch) {
    console.log('[PiP Enhanced] Watching Firefox native mod for changes...');
  } else {
    console.log('[PiP Enhanced] Firefox native mod built -> dist/');
    console.log('  - dist/defaults/pref/pip-enhanced-prefs.js');
    console.log('  - dist/pip-enhanced.cfg');
    console.log('  - dist/pip-enhanced/PipEnhancedParent.sys.mjs');
    console.log('  - dist/pip-enhanced/PipEnhancedChild.sys.mjs');
    console.log('  - dist/pip-enhanced/player-bundle.js');
  }
}

run().catch((err) => {
  console.error('[PiP Enhanced] Build failed:', err);
  process.exit(1);
});
