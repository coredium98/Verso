#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="Verso"
OUT_DIR="${1:-${ROOT_DIR}/dist.noindex}"
APP_BUNDLE="${OUT_DIR}/${APP_NAME}.app"
CONTENTS_DIR="${APP_BUNDLE}/Contents"
MACOS_DIR="${CONTENTS_DIR}/MacOS"
RESOURCES_DIR="${CONTENTS_DIR}/Resources"

cd "${ROOT_DIR}"

echo "Building the shared Rust core..."
"${ROOT_DIR}/scripts/build-core.sh"

echo "Building ${APP_NAME} macOS daemon (release)..."
"${ROOT_DIR}/scripts/build-mac.sh"

BIN_PATH="$(swift build -c release --show-bin-path)/${APP_NAME}"

rm -rf "${APP_BUNDLE}"
mkdir -p "${MACOS_DIR}" "${RESOURCES_DIR}"

cp "${BIN_PATH}" "${MACOS_DIR}/${APP_NAME}"
chmod +x "${MACOS_DIR}/${APP_NAME}"
cp "${ROOT_DIR}/apps/desktop-macos/Resources/Info.plist" "${CONTENTS_DIR}/Info.plist"
cp -R "${ROOT_DIR}/apps/desktop-macos/Resources/"*.lproj "${RESOURCES_DIR}/"

cp -R "${ROOT_DIR}/.cache/exiftool/macos" "${RESOURCES_DIR}/exiftool"

# macOS only signs programs that are in this folder. Texts must stay out of it.
HELPERS_DIR="${CONTENTS_DIR}/Helpers"
mkdir -p "${HELPERS_DIR}" "${RESOURCES_DIR}/licenses"
cp "${ROOT_DIR}/.cache/describer/macos/"{llama-mtmd-cli,*.dylib} "${HELPERS_DIR}/"
cp "${ROOT_DIR}/.cache/describer/macos/"LICENSE-* "${RESOURCES_DIR}/licenses/"

"${ROOT_DIR}/scripts/fetch-models.sh"
if [[ -d "${ROOT_DIR}/.cache/models/FaceEmbedding.mlmodelc" ]]; then
    mkdir -p "${RESOURCES_DIR}/models"
    cp -R "${ROOT_DIR}/.cache/models/FaceEmbedding.mlmodelc" "${RESOURCES_DIR}/models/"
fi

ICON_WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/verso-icon.XXXXXX")"
trap 'rm -rf "${ICON_WORK_DIR}"' EXIT
swift "${ROOT_DIR}/scripts/generate-icon.swift" --mac "${ICON_WORK_DIR}"
iconutil -c icns "${ICON_WORK_DIR}/AppIcon.iconset" -o "${RESOURCES_DIR}/AppIcon.icns"
cp -R "${ICON_WORK_DIR}/Logos" "${RESOURCES_DIR}/"

SIGN_IDENTITY="${VERSO_SIGN_IDENTITY:-}"
if [[ -z "${SIGN_IDENTITY}" ]]; then
    if security find-identity -v -p codesigning 2>/dev/null | grep -Fq "\"Verso Local Signing\""; then
        SIGN_IDENTITY="Verso Local Signing"
    else
        SIGN_IDENTITY="-"
    fi
fi

if [[ "${SIGN_IDENTITY}" == "-" ]]; then
    codesign --force --deep --sign - "${APP_BUNDLE}" >/dev/null 2>&1
    echo "Bundled ${APP_BUNDLE} (ad-hoc signature; run 'make setup-signing' once for stable macOS folder permissions)"
else
    codesign --force --deep --sign "${SIGN_IDENTITY}" "${APP_BUNDLE}" >/dev/null 2>&1
    echo "Bundled ${APP_BUNDLE} (signed with '${SIGN_IDENTITY}')"
fi
