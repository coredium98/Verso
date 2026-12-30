#!/bin/zsh
# analyze.sh <photos root> <work root>: each collection gets its own index, Mac clues then Windows clues.
S=${VERSO_STUDY:?folder of the photos and of the results}; HERE=${0:A:h}; REPO=$(git -C "$HERE" rev-parse --show-toplevel); cd "$REPO"
T=$PWD/apps/desktop-macos/Tests/VersoCoreTests/MeasurePhotos.swift; trap "rm -f $T" EXIT; cp "$REPO/research/shared/MeasurePhotos.swift" $T
swift build --build-tests 2>&1 | grep -E "error:"; mkdir -p $2
one(){ n=$(basename $1); [ -f $2/$n/done ] && return
  for try in 1 2; do [ -d "$2/$n" ] && [ ! -f "$2/$n/done" ] && mv "$2/$n" "$2/../failed-$n-$RANDOM"
    r=$(VERSO_PHOTOS=$1 VERSO_TRIAL=$2/$n timeout 150 swift test --skip-build --filter MeasurePhotos 2>&1 | grep -E "ANALYZED")
    if [[ "$r" == *"scans true"* ]]; then touch $2/$n/done; echo "$n $r"; return; fi; done; echo "$n FAILED"; }
for d in $1/*(/); do n=$(basename $d); part=$(basename $1); [[ $part == train || $part == validation || $part == test ]] && ! grep -q "^$part $((10#$n)) total" $S/study/fetch.log && continue; one $d $2; done
rm -f $T
VERSO_WORK=$2 CARGO_TARGET_DIR=$S/cores/target-dev cargo test --release -q --manifest-path $S/cores/dev/Cargo.toml -p verso-core --test windows_index -- --nocapture 2>&1 | grep -E "^WINDOWS|error|panicked" | wc -l
