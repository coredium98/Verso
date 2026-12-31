#!/usr/bin/env bash
# Builds the Mac app and marks it with the SDK that built it.
#
# macOS gives an app the look of the SDK written in its program. `swift build` writes the oldest
# macOS that the app supports instead, so the window kept the look of macOS 14.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

MINIMUM="$(/usr/libexec/PlistBuddy -c "Print :LSMinimumSystemVersion" apps/desktop-macos/Resources/Info.plist)"
SDK="$(xcrun --sdk macosx --show-sdk-version)"

swift build -c release \
  -Xlinker -platform_version -Xlinker macos -Xlinker "${MINIMUM}" -Xlinker "${SDK}"

PROGRAM="$(swift build -c release --show-bin-path)/Verso"
MARKS="$(vtool -show-build "${PROGRAM}" | awk '$1 == "minos" || $1 == "sdk" { print $2 }' | xargs)"
if [[ "${MARKS}" != "${MINIMUM} ${SDK}" ]]; then
  echo "error: ${PROGRAM} is marked '${MARKS}' instead of '${MINIMUM} ${SDK}'" >&2
  exit 1
fi
echo "Built for macOS ${MINIMUM} and later, with the look of macOS ${SDK}"
