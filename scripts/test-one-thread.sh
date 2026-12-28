#!/usr/bin/env bash
# Runs the Swift tests, already built, with a single shared thread. Code that blocks it while
# waiting for other work to finish stops here, instead of freezing the app on a Mac with few cores.
set -euo pipefail

LIMIT_SECONDS=90
# `swift test` itself needs several threads, so only the program that runs the tests is limited.
HELPER="$(dirname "$(xcrun --find swift)")/../libexec/swift/pm/swiftpm-testing-helper"
BUNDLE="$(find -L "$(swift build --show-bin-path)" -maxdepth 1 -name '*Tests.xctest' | head -1)"
PLATFORM="$(xcrun --sdk macosx --show-sdk-platform-path)/Developer"
TESTS="$BUNDLE/Contents/MacOS/$(basename "$BUNDLE" .xctest)"

export DYLD_FRAMEWORK_PATH="$PLATFORM/Library/Frameworks:$PLATFORM/Library/PrivateFrameworks"
export DYLD_LIBRARY_PATH="$PLATFORM/usr/lib"
LIBDISPATCH_COOPERATIVE_POOL_STRICT=1 \
  "$HELPER" --test-bundle-path "$TESTS" "$TESTS" --testing-library swift-testing &
RUNNER=$!

for ((waited = 0; waited < LIMIT_SECONDS; waited++)); do
  if ! kill -0 "$RUNNER" 2>/dev/null; then
    wait "$RUNNER"
    exit
  fi
  sleep 1
done

echo "The tests did not finish in ${LIMIT_SECONDS} s. What every thread is waiting for:"
sample "$RUNNER" 1 2>/dev/null || true
kill "$RUNNER"
exit 1
