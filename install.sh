#!/usr/bin/env bash
# Install or update Stash Desktop from the latest GitHub Release (macOS & Linux).
#
# One-liner:
#   curl -fsSL https://raw.githubusercontent.com/hariharen9/stash-desktop/main/install.sh | bash
#
# Options:
#   --version v0.4.0   Install a specific release tag
#   --portable         macOS: install portable zip; Linux: install AppImage
#   --appimage         Linux: force AppImage install to ~/.local/bin (no sudo)
#   --dry-run          Print selected asset URL without downloading/installing
set -euo pipefail

REPO="hariharen9/stash-desktop"
APP_NAME="Stash Desktop"
VERSION="${VERSION:-}"
PORTABLE=0
FORCE_APPIMAGE=0
DRY_RUN=0

info() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --version|-v)
      [ $# -ge 2 ] || die "Missing value for $1"
      VERSION="$2"
      shift 2
      ;;
    --portable)
      PORTABLE=1
      shift
      ;;
    --appimage)
      FORCE_APPIMAGE=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --help|-h)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      die "Unknown option: $1 (try --help)"
      ;;
  esac
done

command -v curl >/dev/null 2>&1 || die "curl is required."

if [ -n "$VERSION" ]; then
  case "$VERSION" in
    v*) TAG="$VERSION" ;;
    *)  TAG="v$VERSION" ;;
  esac
  API_URL="https://api.github.com/repos/${REPO}/releases/tags/${TAG}"
else
  API_URL="https://api.github.com/repos/${REPO}/releases/latest"
fi

info "Fetching release metadata from ${REPO}..."
RELEASE_JSON="$(curl -fsSL -H "User-Agent: stash-desktop-installer" "$API_URL")" \
  || die "Failed to fetch release metadata from ${API_URL}"

# Minimal JSON asset extraction (uses python3 when available, falls back to grep/sed)
find_asset() {
  local pattern="$1"
  if command -v python3 >/dev/null 2>&1; then
    printf '%s' "$RELEASE_JSON" | python3 -c '
import json, re, sys
pat = re.compile(sys.argv[1])
data = json.load(sys.stdin)
for a in data.get("assets", []):
    if pat.search(a.get("name", "")):
        print(data.get("tag_name", ""))
        print(a.get("name", ""))
        print(a.get("browser_download_url", ""))
        sys.exit(0)
sys.exit(1)
' "$pattern" 2>/dev/null
  elif command -v jq >/dev/null 2>&1; then
    printf '%s' "$RELEASE_JSON" | jq -r --arg p "$pattern" '
      .tag_name as $t
      | (.assets // [])
      | map(select(.name | test($p)))
      | first
      | if . then "\($t)\n\(.name)\n\(.browser_download_url)" else empty end
    '
  else
    die "python3 or jq is required to parse GitHub release JSON."
  fi
}

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Darwin)
    case "$ARCH" in
      arm64|aarch64)
        if [ "$PORTABLE" -eq 1 ]; then
          PATTERN='aarch64-apple-darwin-portable\.zip$'
        else
          PATTERN='_aarch64\.dmg$'
        fi
        ;;
      x86_64|amd64)
        if [ "$PORTABLE" -eq 1 ]; then
          PATTERN='x86_64-apple-darwin-portable\.zip$'
        else
          PATTERN='_x64\.dmg$'
        fi
        ;;
      *)
        die "Unsupported macOS architecture: ${ARCH}"
        ;;
    esac
    ;;
  Linux)
    case "$ARCH" in
      x86_64|amd64)
        if [ "$PORTABLE" -eq 1 ] || [ "$FORCE_APPIMAGE" -eq 1 ]; then
          PATTERN='_amd64\.AppImage$'
        elif command -v dpkg >/dev/null 2>&1; then
          PATTERN='_amd64\.deb$'
        elif command -v rpm >/dev/null 2>&1; then
          PATTERN='\.x86_64\.rpm$'
        else
          PATTERN='_amd64\.AppImage$'
        fi
        ;;
      *)
        die "Unsupported Linux architecture: ${ARCH} (currently x86_64 only)."
        ;;
    esac
    ;;
  *)
    die "Unsupported OS: ${OS}. On Windows, use install.ps1."
    ;;
esac

ASSET_INFO="$(find_asset "$PATTERN")" || die "No asset matching /${PATTERN}/ found in release."
TAG_NAME="$(printf '%s\n' "$ASSET_INFO" | sed -n '1p')"
ASSET_NAME="$(printf '%s\n' "$ASSET_INFO" | sed -n '2p')"
DOWNLOAD_URL="$(printf '%s\n' "$ASSET_INFO" | sed -n '3p')"

[ -n "$DOWNLOAD_URL" ] || die "Could not extract download URL for ${ASSET_NAME}."
info "Found ${TAG_NAME}: ${ASSET_NAME}"

if [ "$DRY_RUN" -eq 1 ]; then
  ok "Dry run complete. Would download: ${DOWNLOAD_URL}"
  exit 0
fi

TMP_DIR="$(mktemp -d)"
MOUNT_POINT=""
cleanup() {
  if [ -n "$MOUNT_POINT" ] && [ -d "$MOUNT_POINT" ]; then
    hdiutil detach "$MOUNT_POINT" -quiet 2>/dev/null || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

OUT_FILE="${TMP_DIR}/${ASSET_NAME}"
info "Downloading ${ASSET_NAME}..."
curl -fL --progress-bar -H "User-Agent: stash-desktop-installer" -o "$OUT_FILE" "$DOWNLOAD_URL"
ok "Downloaded ${ASSET_NAME}"

if [ "$OS" = "Darwin" ]; then
  info "Stopping running ${APP_NAME} (if any)..."
  osascript -e "quit app \"${APP_NAME}\"" 2>/dev/null || true
  pkill -x "$APP_NAME" 2>/dev/null || true
  sleep 0.5

  INSTALL_DIR="/Applications"
  if [ ! -w "$INSTALL_DIR" ]; then
    INSTALL_DIR="${HOME}/Applications"
    mkdir -p "$INSTALL_DIR"
    warn "/Applications is not writable; installing to ${INSTALL_DIR}"
  fi
  DEST_APP="${INSTALL_DIR}/${APP_NAME}.app"

  if [[ "$ASSET_NAME" == *.zip ]]; then
    EXTRACT_DIR="${TMP_DIR}/extract"
    mkdir -p "$EXTRACT_DIR"
    ditto -x -k "$OUT_FILE" "$EXTRACT_DIR"
    SRC_APP="$(find "$EXTRACT_DIR" -maxdepth 2 -name "*.app" -type d | head -n 1)"
    [ -n "$SRC_APP" ] || die "Could not find .app bundle inside zip."
    rm -rf "$DEST_APP"
    ditto "$SRC_APP" "$DEST_APP"
  else
    MOUNT_POINT="${TMP_DIR}/dmg"
    mkdir -p "$MOUNT_POINT"
    hdiutil attach "$OUT_FILE" -mountpoint "$MOUNT_POINT" -nobrowse -quiet
    SRC_APP="$(find "$MOUNT_POINT" -maxdepth 1 -name "*.app" -type d | head -n 1)"
    [ -n "$SRC_APP" ] || die "Could not find .app bundle inside DMG."
    rm -rf "$DEST_APP"
    ditto "$SRC_APP" "$DEST_APP"
    hdiutil detach "$MOUNT_POINT" -quiet
    MOUNT_POINT=""
  fi

  # Remove quarantine flag so ad-hoc signed releases launch cleanly
  xattr -cr "$DEST_APP" 2>/dev/null || true
  ok "Installed ${APP_NAME} ${TAG_NAME} to ${DEST_APP}"
  info "Launch with: open \"${DEST_APP}\""
else
  # Linux
  if [[ "$ASSET_NAME" == *.deb ]]; then
    info "Installing Debian package (may prompt for sudo)..."
    sudo dpkg -i "$OUT_FILE" || sudo apt-get install -f -y
    ok "Installed ${APP_NAME} ${TAG_NAME} (.deb)"
  elif [[ "$ASSET_NAME" == *.rpm ]]; then
    info "Installing RPM package (may prompt for sudo)..."
    if command -v dnf >/dev/null 2>&1; then
      sudo dnf install -y "$OUT_FILE"
    else
      sudo rpm -Uvh --replacepkgs "$OUT_FILE"
    fi
    ok "Installed ${APP_NAME} ${TAG_NAME} (.rpm)"
  else
    BIN_DIR="${HOME}/.local/bin"
    mkdir -p "$BIN_DIR"
    DEST_BIN="${BIN_DIR}/stash-desktop"
    install -m 755 "$OUT_FILE" "$DEST_BIN"
    ok "Installed AppImage for ${APP_NAME} ${TAG_NAME} to ${DEST_BIN}"
    case ":${PATH}:" in
      *":${BIN_DIR}:"*) ;;
      *) warn "Add ${BIN_DIR} to your PATH to run 'stash-desktop' from anywhere." ;;
    esac
  fi
fi
