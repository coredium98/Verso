#!/bin/zsh
# appread.sh <part>: faces and clothes as Verso itself reads them, one index for each complete collection.
S=${VERSO_STUDY:?folder of the photos and of the results}; HERE=${0:A:h}; REPO=$(git -C "$HERE" rev-parse --show-toplevel); R=$S/study2; cd "$REPO"
T=$PWD/apps/desktop-macos/Tests/VersoCoreTests/MeasurePhotos.swift; trap "rm -f $T" EXIT; cp "$REPO/research/shared/MeasurePhotos.swift" $T
swift build --build-tests 2>&1 | grep -E "error:"; mkdir -p $R/app/$1
one(){ n=$1; w=$R/app/$2/$n; [ -f $w.done ] && return; [ -d $w ] && mv $w $w.failed-$RANDOM
  r=$(VERSO_PHOTOS=$R/photos/$2/$n VERSO_TRIAL=$w timeout 150 swift test --skip-build --filter MeasurePhotos 2>&1 | grep ANALYZED)
  [[ "$r" == *"scans true"* ]] && { touch $w.done; rm -rf $w/Album; echo "$n $r"; } || echo "$n FAILED"; }
for d in $R/photos/$1/*.done; do one $(basename $d .done) $1; done
