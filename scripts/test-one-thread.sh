#!/usr/bin/env bash
# Runs the Swift tests, already built, with a single shared thread. Code that blocks it while
# waiting for other work to finish stops here, instead of freezing the app on a Mac with few cores.
set -euo pipefail

# A frozen test says nothing more. A slow computer still finishes one test after the other.
SILENCE_SECONDS=60
LIMIT_SECONDS=300
# `swift test` itself needs several threads, so only the program that runs the tests is limited.
HELPER="$(dirname "$(xcrun --find swift)")/../libexec/swift/pm/swiftpm-testing-helper"
BUNDLE="$(find -L "$(swift build --show-bin-path)" -maxdepth 1 -name '*Tests.xctest' | head -1)"
PLATFORM="$(xcrun --sdk macosx --show-sdk-platform-path)/Developer"
TESTS="$BUNDLE/Contents/MacOS/$(basename "$BUNDLE" .xctest)"

export DYLD_FRAMEWORK_PATH="$PLATFORM/Library/Frameworks:$PLATFORM/Library/PrivateFrameworks"
export DYLD_LIBRARY_PATH="$PLATFORM/usr/lib"
OUTPUT="$(mktemp "${TMPDIR:-/tmp}/verso-one-thread.XXXXXX")"
trap 'rm -f "$OUTPUT"' EXIT
LIBDISPATCH_COOPERATIVE_POOL_STRICT=1 \
  "$HELPER" --test-bundle-path "$TESTS" "$TESTS" --testing-library swift-testing >"$OUTPUT" 2>&1 &
RUNNER=$!

size=0
silent=0
for ((waited = 0; waited < LIMIT_SECONDS && silent < SILENCE_SECONDS; waited++)); do
  if ! kill -0 "$RUNNER" 2>/dev/null; then
    status=0
    wait "$RUNNER" || status=$?
    cat "$OUTPUT"
    exit "$status"
  fi
  sleep 1
  now="$(stat -f %z "$OUTPUT")"
  if [[ "$now" == "$size" ]]; then silent=$((silent + 1)); else silent=0; fi
  size="$now"
done

cat "$OUTPUT"
echo "The tests stopped after ${waited} s, ${silent} s of them in silence. What every thread is waiting for:"
sample "$RUNNER" 1 2>/dev/null || true
kill "$RUNNER"
exit 1
