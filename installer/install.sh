#!/usr/bin/env bash
set -euo pipefail

UNINSTALL=0
FIREFOX_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --uninstall|-u)
      UNINSTALL=1
      shift
      ;;
    --firefox-dir|-d)
      FIREFOX_DIR="${2:-}"
      shift 2
      ;;
    *)
      echo "Usage: $0 [--uninstall] [--firefox-dir /path/to/firefox]" >&2
      exit 1
      ;;
  esac
done

find_firefox_dir() {
  local candidates=(
    "/Applications/Firefox.app/Contents/Resources"
    "/Applications/Firefox Developer Edition.app/Contents/Resources"
    "/Applications/Firefox Nightly.app/Contents/Resources"
    "/Applications/Zen Browser.app/Contents/Resources"
    "/usr/lib/firefox"
    "/usr/lib64/firefox"
    "/opt/firefox"
    "/usr/lib/firefox-esr"
    "/usr/lib/librewolf"
  )
  for dir in "${candidates[@]}"; do
    if [[ -f "$dir/omni.ja" ]]; then
      echo "$dir"
      return 0
    fi
  done
  return 1
}

if [[ -z "$FIREFOX_DIR" ]]; then
  FIREFOX_DIR=$(find_firefox_dir) || {
    echo "[PiP Enhanced] Firefox installation directory not found. Pass --firefox-dir manually." >&2
    exit 1
  }
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$SCRIPT_DIR/../dist"
if [[ ! -f "$DIST_DIR/pip-enhanced.cfg" ]]; then
  DIST_DIR="$SCRIPT_DIR"
fi

SUDO=""
if [[ ! -w "$FIREFOX_DIR" ]]; then
  SUDO="sudo"
fi

PREF_DEST="$FIREFOX_DIR/defaults/pref/pip-enhanced-prefs.js"
CFG_DEST="$FIREFOX_DIR/pip-enhanced.cfg"
MOD_DEST="$FIREFOX_DIR/pip-enhanced"

clear_startup_cache() {
  local roots=(
    "$HOME/Library/Caches/Firefox/Profiles"
    "$HOME/Library/Caches/zen/Profiles"
    "$HOME/Library/Caches/Floorp/Profiles"
    "$HOME/Library/Caches/LibreWolf/Profiles"
    "$HOME/.cache/mozilla/firefox"
    "$HOME/.cache/zen"
    "$HOME/.cache/floorp"
    "$HOME/.cache/librewolf"
  )
  for root in "${roots[@]}"; do
    if [[ -d "$root" ]]; then
      for profile in "$root"/*; do
        if [[ -d "$profile/startupCache" ]]; then
          rm -rf "$profile/startupCache" 2>/dev/null || true
        fi
      done
    fi
  done
}

if [[ "$UNINSTALL" -eq 1 ]]; then
  $SUDO rm -rf "$PREF_DEST" "$CFG_DEST" "$MOD_DEST"
  clear_startup_cache
  echo "[PiP Enhanced] Uninstalled from: $FIREFOX_DIR"
  echo "Restart Firefox to complete removal."
  exit 0
fi

if [[ ! -f "$DIST_DIR/pip-enhanced/player-bundle.js" ]]; then
  echo "[PiP Enhanced] Build files not found in $DIST_DIR. Run 'npm run build' first." >&2
  exit 1
fi

$SUDO mkdir -p "$FIREFOX_DIR/defaults/pref"

# Warn if another AutoConfig loader (e.g., fx-autoconfig) already defines general.config.filename
for f in "$FIREFOX_DIR/defaults/pref"/*.js; do
  [[ -f "$f" ]] || continue
  [[ "$(basename "$f")" == "pip-enhanced-prefs.js" ]] && continue
  if grep -q 'general\.config\.filename' "$f" 2>/dev/null; then
    echo "[PiP Enhanced] Warning: Another AutoConfig file was detected ($(basename "$f"))." >&2
    echo "  Firefox only loads one AutoConfig .cfg file at a time." >&2
    echo "  If you use fx-autoconfig, see README.md to install via fx-autoconfig/pip-enhanced.uc.js instead." >&2
  fi
done

$SUDO rm -rf "$MOD_DEST"
$SUDO cp "$DIST_DIR/defaults/pref/pip-enhanced-prefs.js" "$PREF_DEST"
$SUDO cp "$DIST_DIR/pip-enhanced.cfg" "$CFG_DEST"
$SUDO cp -R "$DIST_DIR/pip-enhanced" "$MOD_DEST"
clear_startup_cache

echo "[PiP Enhanced] Installed into: $FIREFOX_DIR"
echo "Restart Firefox and open any video with the native PiP button."
