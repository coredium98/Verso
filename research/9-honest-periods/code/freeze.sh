#!/bin/zsh
# freeze.sh: waits for the end of the search, writes the hash of everything that decides, then downloads the photos.
here=${0:A:h}; cd $VERSO_STUDY/study9
[ -e FROZEN ] && { echo "already frozen"; exit 1; }
until grep -q FINISHED find.log; do sleep 5; done
[ $(wc -l < people.jsonl) -ge 40 ] || { echo "not enough people"; exit 1; }
build() { ls -t $VERSO_STUDY/cores/$1/release/deps/$2-* | grep -v '\.' | head -1; }
shasum -a 256 $here/../PROTOCOL.md people.jsonl $here/{core,exam,photos}.py $here/read.sh $here/{honest_cases,windows_index}.rs \
  $here/../../2-year-of-a-face/code/facelib.py $VERSO_STUDY/cores/next/crates/verso-core/src/photo_index/dating.rs \
  $(build target-age honest_cases) $(build target-next honest_cases) $(build target-age windows_index) $(build target-next windows_index) > FROZEN
date; echo "FROZEN $(wc -l < people.jsonl) people"
python3 $here/photos.py download
