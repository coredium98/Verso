#!/bin/zsh
# read.sh: Verso reads the photos of the exam. The Mac app once, then Windows with 1.37.0 and with the new version,
# with AuraFace and with the ArcFace file that a person can add (its folder is in study9/home). No period is asked.
# The app that is installed is not touched. Both copies of the core must be built.
home=$VERSO_STUDY/study9/exam repo=${0:A:h:h:h:h} work=$VERSO_STUDY/study9/exam/work
[ -e $VERSO_STUDY/study9/FROZEN ] || { echo "not frozen"; exit 1; }
[ -d $work/nine ] && { echo "already read"; exit 1; }
mkdir -p $work/nine; print -l $home/photos/*/*.jpg > $work/nine/files.txt
(cd $repo/apps/desktop-macos && VERSO_PHOTOS=$home/photos VERSO_TRIAL=$work/nine swift test --skip-build --filter MeasurePhotos 2>&1 | grep -E "ANALYZED|COPIED|error")
read_with() { # name of the index, folder of the build, home
  b=$(ls -t $VERSO_STUDY/cores/$2/release/deps/windows_index-* | grep -v '\.' | head -1)
  mkdir -p $home/$1/work/nine; ln -sfn $home/people $home/$1/people; ln -sfn $work/nine/files.txt $home/$1/work/nine/files.txt
  (cd $4 && HOME=$3 VERSO_WORK=$work INDEX_NAME=$1 ONLY=nine $b --nocapture 2>&1 | grep -E "^WINDOWS|error|panicked")
  ln -sfn $work/nine/$1 $home/$1/work/nine/Windows
}
v137=$VERSO_STUDY/cores/v137/crates/verso-core next=$VERSO_STUDY/cores/next/crates/verso-core
read_with win-v137 target-age $HOME $v137
read_with win-next target-next $HOME $next
read_with arc-v137 target-age $VERSO_STUDY/study9/home $v137
read_with arc-next target-next $VERSO_STUDY/study9/home $next
echo READ
