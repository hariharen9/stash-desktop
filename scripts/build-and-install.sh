#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

NO_LAUNCH=0
INSTALL_DEPS=0
for arg in "$@"; do
  case "$arg" in
    --no-launch) NO_LAUNCH=1 ;;
    --install-deps) INSTALL_DEPS=1 ;;
  esac
done

echo "==> Stash Desktop: build & install from source"

if [ "$INSTALL_DEPS" -eq 1 ] || [ ! -d "node_modules" ]; then
  echo "==> Installing npm dependencies..."
  npm install
fi

OS="$(uname -s)"
if [ "$OS" = "Darwin" ]; then
  pkill -x "stash-desktop" 2>/dev/null || true
  pkill -x "Stash Desktop" 2>/dev/null || true

  echo "==> Building macOS release bundle..."
  npm run desktop:build

  APP_SRC="src-tauri/target/release/bundle/macos/Stash Desktop.app"
  APP_DST="/Applications/Stash Desktop.app"
  if [ ! -d "$APP_SRC" ]; then
    echo "Error: Built app not found at $APP_SRC" >&2
    exit 1
  fi

  echo "==> Installing to $APP_DST..."
  rm -rf "$APP_DST"
  cp -R "$APP_SRC" "$APP_DST"
  xattr -cr "$APP_DST" 2>/dev/null || true

  echo "==> Done! Stash Desktop has been updated."
  if [ "$NO_LAUNCH" -eq 0 ]; then
    open "$APP_DST"
  fi
else
  pkill -x "stash-desktop" 2>/dev/null || true

  echo "==> Building Linux release bundle..."
  npm run desktop:build

  DEB_FILE="$(ls -t src-tauri/target/release/bundle/deb/*.deb 2>/dev/null | head -n 1 || true)"
  if [ -n "$DEB_FILE" ] && command -v dpkg >/dev/null 2>&1; then
    echo "==> Installing $DEB_FILE (requires sudo)..."
    sudo dpkg -i "$DEB_FILE"
    echo "==> Done! Stash Desktop has been updated."
  else
    APPIMAGE="$(ls -t src-tauri/target/release/bundle/appimage/*.AppImage 2>/dev/null | head -n 1 || true)"
    echo "==> Built bundles in src-tauri/target/release/bundle/."
    if [ -n "$APPIMAGE" ]; then
      echo "    AppImage: $APPIMAGE"
    fi
  fi
fi
