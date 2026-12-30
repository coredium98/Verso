#!/bin/zsh
# Copies the core being written next to the two published ones.
S=${VERSO_STUDY:?folder of the photos and of the results}; HERE=${0:A:h}; REPO=$(git -C "$HERE" rev-parse --show-toplevel); mkdir -p $S/cores/dev; cd "$REPO"
rsync -a --delete --exclude target --exclude node_modules --exclude .build --exclude dist.noindex --exclude .git --exclude 'crates/verso-core/tests/cases.rs' --exclude 'crates/verso-core/tests/windows_index.rs' --exclude 'crates/verso-core/tests/restudy.rs' --exclude 'crates/verso-core/tests/clues.rs' Cargo.toml Cargo.lock crates shared apps/desktop-tauri $S/cores/dev/ 
mkdir -p $S/cores/dev/apps; [ -d $S/cores/dev/desktop-tauri ] && rm -rf $S/cores/dev/apps/desktop-tauri && mv $S/cores/dev/desktop-tauri $S/cores/dev/apps/
mkdir -p $S/cores/dev/crates/verso-core/tests; cp $HERE/restudy.rs $S/cores/new/crates/verso-core/tests/windows_index.rs $S/cores/dev/crates/verso-core/tests/
