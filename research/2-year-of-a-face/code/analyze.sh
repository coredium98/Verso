#!/bin/zsh
# analyze.sh <part>: one index for all the people of a part, Mac then Windows.
S=${VERSO_STUDY:?folder of the photos and of the results}; HERE=${0:A:h}; REPO=$(git -C "$HERE" rev-parse --show-toplevel); R=$S/faces; p=$1; cd "$REPO"
[ -d $R/work/$p ] && { echo "already there"; exit 1; }
mkdir -p $R/work/$p; python3 - $R/photos/$p > $R/work/$p/files.txt <<'P'
import sys,glob
for f in sorted(glob.glob(sys.argv[1]+'/*/*.jpg')): print(f)
P
T=$PWD/apps/desktop-macos/Tests/VersoCoreTests/MeasurePhotos.swift; trap "rm -f $T" EXIT; cp "$REPO/research/shared/MeasurePhotos.swift" $T
swift build --build-tests 2>&1 | grep -E "error:"
VERSO_PHOTOS=$R/photos/$p VERSO_TRIAL=$R/work/$p timeout 400 swift test --skip-build --filter MeasurePhotos 2>&1 | grep -E "ANALYZED|COPIED|error"
rm -f $T
VERSO_WORK=$R/work CARGO_TARGET_DIR=$S/cores/target-dev cargo test --release -q --manifest-path $S/cores/dev/Cargo.toml -p verso-core --test windows_index -- --nocapture 2>&1 | grep -E "^WINDOWS|error|panicked"
