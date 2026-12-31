#!/bin/zsh
# libraries.sh <part> [copy of the core]: Verso itself reads the photos, the Mac app then the Windows core.
# `MeasurePhotos.swift` and `windows_index.rs` (in the tests of the copy) must already be there. The app that is installed is not touched.
# The Windows core reads every part that it has not read yet, so it runs after the last Mac part.
part=$1 copy=$2 home=$VERSO_STUDY/study8/core repo=${0:A:h:h:h:h}
[ -d $home/work/$part ] && { echo "already there"; exit 1; }
mkdir -p $home/work/$part; print -l $home/photos/$part/*/*.jpg > $home/work/$part/files.txt
(cd $repo && VERSO_PHOTOS=$home/photos/$part VERSO_TRIAL=$home/work/$part swift test --skip-build --filter MeasurePhotos 2>&1 | grep -E "ANALYZED|COPIED|error")
[ -n "$copy" ] && (cd $copy && VERSO_WORK=$home/work cargo test --release -q -p verso-core --test windows_index -- --nocapture 2>&1 | grep -E "^WINDOWS|error|panicked")
