# Picture-in-Picture Enhanced (Firefox Native)

A native **Firefox** upgrade for the built-in Picture-in-Picture window (`chrome://global/content/pictureinpicture/player.xhtml`) powered by Firefox AutoConfig + `JSWindowActor` + Preact.

No browser extension, no fake titlebar, no `userChrome.css` hacks — clicking Firefox's built-in PiP button (or pressing `Ctrl+Shift+]`) opens the **100% native frameless Firefox PiP window** upgraded with a minimalist YouTube-inspired HUD, perceptual volume, gestures, SponsorBlock, and subtitles.

## Features

- **100% Native Frameless Window:** runs directly inside Firefox's built-in `player.xhtml` with native OS dragging (`-moz-window-dragging`), shadows, resizing, and Firefox's own PiP button & `Ctrl+Shift+]` shortcut.
- **Minimalist HUD & Auto-Hide:** clean bottom gradient bar, thin white progress bar, YouTube-style hover volume slider (silent slider drag; top OSD appears only on scroll wheel / keyboard), center `-5s / Play-Pause / +5s` controls, and smooth auto-hide.
- **Perceptual Volume & Gestures:** logarithmic volume curve (`x²`), mouse-wheel scrolling anywhere over the PiP window (`Shift` for 1% fine control), left/right double-click seek accumulation (`-5s → -10s → -15s`), hold-center for temporary `2×` speed, timeline preview tooltip, and frame-by-frame stepping.
- **YouTube & YouTube Music Integration:** synced repeat toggle (with anti-autoplay guard on YouTube and `Off / Repeat All / Repeat One` on YT Music), `Prev / Next` track buttons, and live SPA metadata updates via `PipEnhancedChild`.
- **Automatic SponsorBlock Integration:** automatically reads your existing Firefox SponsorBlock extension preferences (categories, auto-skip rules, custom bar colors) with privacy-preserving 4-char SHA-256 hash prefix lookups, colored timeline markers, `Highlight` / `Skip` pills, and a compact right-side skip toast with `↩` undo (even when the YouTube tab's SponsorBlock extension triggers the skip first).
- **Subtitles (YouTube Live + `.ytt` + HTML5 `<track>`):** hover language selector on the `CC` button with font-size controls, live YouTube caption sync, automatic lift above the footer when controls appear, drag-and-drop local `.ytt` / `srv3` files (with styling, karaoke timing, and `<ruby>` furigana), and automatic hiding of `CC` on non-YouTube sites without subtitles.
- **Auto-Detected Localization (8 Languages):** English, Russian, Ukrainian, Spanish, German, French, Portuguese, and Japanese — automatically matched to your Firefox UI locale.

## Supported Browsers

| Browser | Status | Notes |
| :--- | :--- | :--- |
| **Firefox** (115 – 154+) | Supported | Includes `safeForUntrustedWebProcess: true` for Firefox 154+ |
| **Firefox Developer Edition / Nightly** | Supported | Auto-detected by installer |
| **Zen Browser** | Supported | Auto-detected by installer |
| **Floorp / LibreWolf / Waterfox** | Supported | Auto-detected or via `-FirefoxDir` / `--firefox-dir` |

## Quick Install

1. Download `picture-in-picture-enhanced-firefox-v*.zip` from **GitHub Releases** and extract it.
2. Run the installer for your OS and restart Firefox:

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```
*(Uninstall: `powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall`)*

**macOS / Linux:**
```bash
bash ./install.sh
```
*(Uninstall: `bash ./install.sh --uninstall`)*

> Pass `-FirefoxDir "C:\Path\To\Browser"` (Windows) or `--firefox-dir /path/to/browser` (macOS/Linux) for custom install paths.

## Installing with `fx-autoconfig` (UserChromeJS)

Firefox only loads **one** AutoConfig `.cfg` file at a time. If you already use [`fx-autoconfig`](https://github.com/MrOtherGuy/fx-autoconfig) (or another AutoConfig loader), do **not** run `install.ps1` / `install.sh` — instead, install as a `.uc.js` script:

1. Copy `fx-autoconfig/pip-enhanced.uc.js` into your profile's `chrome/JS/` folder.
2. Copy the `pip-enhanced/` folder into your profile's `chrome/` folder (so `chrome/pip-enhanced/player-bundle.js` exists).
3. Clear Startup Cache in `about:support` and restart Firefox.

## Keyboard Shortcuts (inside PiP Window)

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + ]` | Open / close native Firefox PiP |
| `Space` / `K` | Play / Pause |
| `←` / `→` | Seek back / forward 5s |
| `J` / `L` | Seek back / forward 10s |
| `,` / `.` | Frame step backward / forward |
| `0` – `9` | Jump to `0%` – `90%` |
| `Home` / `End` | Jump to start / end |
| `↑` / `↓` | Volume up / down (hold `Shift` for 1% step) |
| `M` | Mute / Unmute |
| `R` | Cycle Repeat mode |
| `C` | Toggle subtitles |
| `<` / `>` | Playback speed `-0.25×` / `+0.25×` |
| `Enter` | Skip active SponsorBlock segment |

## Privacy & Security

Because Firefox WebExtensions cannot modify `chrome://global/content/pictureinpicture/player.xhtml`, this mod uses Firefox's official [AutoConfig](https://support.mozilla.org/en-US/kb/customizing-firefox-using-autoconfig) mechanism. Here is everything it touches:

- **Installed files (only 3 locations):**
  - `<FirefoxDir>/defaults/pref/pip-enhanced-prefs.js` — points Firefox AutoConfig to `pip-enhanced.cfg`.
  - `<FirefoxDir>/pip-enhanced.cfg` — registers `resource://pip-enhanced/`, registers the `PipEnhanced` `JSWindowActor`, and injects the HUD into `player.xhtml` only.
  - `<FirefoxDir>/pip-enhanced/` — actor modules, CSS, and the compiled Preact HUD bundle.
- **Zero telemetry & strict network allowlist:** no analytics, no remote scripts, no tracking. Parent-process `fetchRemoteJson()` is strictly allowlisted to `https://sponsor.ajay.app` (using 4-character SHA-256 hash prefixes so full video IDs are never sent).
- **Clean uninstall:** Firefox's built-in PiP text-tracks overlay is disabled on the **default** preference branch only (not written to your profile's `prefs.js`). Running `-Uninstall` / `--uninstall` removes all mod files and restores Firefox to its exact stock state.
- **Reproducible CI releases:** every GitHub Release archive is built directly from source by GitHub Actions and published with `SHA256SUMS.txt`.

## Build from Source

```bash
npm install
npm run typecheck
npm test
npm run build
```

Then run `powershell -ExecutionPolicy Bypass -File .\installer\install.ps1` (Windows) or `bash ./installer/install.sh` (macOS/Linux) to deploy `dist/` into your browser.

## Architecture

- `src/firefox/config-prefs.js` + `src/firefox/bootstrap.cfg` — Firefox AutoConfig (and `fx-autoconfig` `.uc.js`) entry point registering `resource://pip-enhanced/`, the `PipEnhanced` `JSWindowActor`, and injecting the HUD into `player.xhtml`.
- `src/firefox/actors/PipEnhancedChild.sys.mjs` & `PipEnhancedParent.sys.mjs` — Gecko content/parent actors bridging `<video>`, YouTube/YTM controls, live YouTube captions, `--sb-category-*`, and allowlisted SponsorBlock API fetches to the native PiP window.
- `src/firefox/player/` — Preact HUD, `NativeYttOverlay`, `sponsorblock-sync.ts`, and 8-language `i18n.ts` compiled into `dist/pip-enhanced/player-bundle.js`.
- `src/features/` — shared pure TypeScript modules (`volume`, `sponsorblock`, `ytt`) covered by Vitest unit tests.

## License

[MIT](./LICENSE)
