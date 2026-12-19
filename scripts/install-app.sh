#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="Verso"
TARGET_APP="/Applications/${APP_NAME}.app"
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"

STAGING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/verso-stage.XXXXXX")"
trap 'rm -rf "${STAGING_DIR}"' EXIT

"${ROOT_DIR}/scripts/bundle-app.sh" "${STAGING_DIR}"

# Unregister and remove any legacy local build bundles so Spotlight and LaunchServices never see duplicates.
for legacy_dir in "${ROOT_DIR}/dist" "${ROOT_DIR}/dist.noindex"; do
    if [[ -d "${legacy_dir}/${APP_NAME}.app" && -x "${LSREGISTER}" ]]; then
        "${LSREGISTER}" -u "${legacy_dir}/${APP_NAME}.app" >/dev/null 2>&1 || true
    fi
    rm -rf "${legacy_dir}"
done

WAS_RUNNING=0
if pgrep -x "${APP_NAME}" >/dev/null 2>&1; then
    WAS_RUNNING=1
    pkill -TERM -x "${APP_NAME}" >/dev/null 2>&1 || true
    for _ in {1..20}; do
        pgrep -x "${APP_NAME}" >/dev/null 2>&1 || break
        sleep 0.1
    done
    pkill -KILL -x "${APP_NAME}" >/dev/null 2>&1 || true
fi

rm -rf "${TARGET_APP}"
ditto "${STAGING_DIR}/${APP_NAME}.app" "${TARGET_APP}"

if [[ -x "${LSREGISTER}" ]]; then
    "${LSREGISTER}" -f "${TARGET_APP}" >/dev/null 2>&1 || true
fi

echo "Installed ${TARGET_APP}"

if [[ "${WAS_RUNNING}" -eq 1 ]]; then
    sleep 0.4
    open "${TARGET_APP}" || (sleep 0.6 && open "${TARGET_APP}")
fi
