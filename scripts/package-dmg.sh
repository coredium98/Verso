#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "${1:-${ROOT_DIR}/dist.noindex}"
# Complete path: the script changes folder.
OUT_DIR="$(cd "${1:-${ROOT_DIR}/dist.noindex}" && pwd)"
SKIP_BUNDLE="${2:-}"

APP_BUNDLE="${OUT_DIR}/Verso.app"
DMG_PATH="${OUT_DIR}/Verso-macOS-arm64.dmg"
ZIP_PATH="${OUT_DIR}/Verso-macOS-arm64.zip"
CHECKSUM_PATH="${OUT_DIR}/SHA256SUMS-macos.txt"

cd "${ROOT_DIR}"

if [[ "${SKIP_BUNDLE}" != "--skip-bundle" || ! -d "${APP_BUNDLE}" ]]; then
  "${ROOT_DIR}/scripts/bundle-app.sh" "${OUT_DIR}"
fi

STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/verso-dmg-stage.XXXXXX")"
trap 'rm -rf "${STAGE_DIR}"' EXIT

cp -R "${APP_BUNDLE}" "${STAGE_DIR}/Verso.app"
ln -s /Applications "${STAGE_DIR}/Applications"

rm -f "${DMG_PATH}" "${ZIP_PATH}" "${CHECKSUM_PATH}"

echo "Creating drag-and-drop disk image ${DMG_PATH}..."
hdiutil create \
  -volname "Verso" \
  -srcfolder "${STAGE_DIR}" \
  -ov \
  -format UDZO \
  "${DMG_PATH}" >/dev/null

echo "Creating zip archive ${ZIP_PATH}..."
ditto -c -k --sequesterRsrc --keepParent "${APP_BUNDLE}" "${ZIP_PATH}"

(
  cd "${OUT_DIR}"
  shasum -a 256 "Verso-macOS-arm64.dmg" "Verso-macOS-arm64.zip" > "${CHECKSUM_PATH}"
)

echo "Packaged macOS distribution artifacts:"
cat "${CHECKSUM_PATH}"
