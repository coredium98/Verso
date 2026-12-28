#!/usr/bin/env bash
# Runs the Swift tests with a single shared thread. Code that blocks it while waiting for other
# work to finish stops here, instead of freezing the app on a Mac with few cores.
set -uo pipefail

LIMIT_SECONDS=90
LIBDISPATCH_COOPERATIVE_POOL_STRICT=1 swift test --skip-build &
TESTS=$!

for ((waited = 0; waited < LIMIT_SECONDS; waited++)); do
  if ! kill -0 "$TESTS" 2>/dev/null; then
    wait "$TESTS"
    exit $?
  fi
  sleep 1
done

echo "The tests did not finish in ${LIMIT_SECONDS} s. What every thread is waiting for:"
RUNNER=$(pgrep -P "$TESTS" | head -1)
sample "${RUNNER:-$TESTS}" 1 -mayDie 2>/dev/null
kill ${RUNNER:+"$RUNNER"} "$TESTS"
exit 1
