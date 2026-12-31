#!/bin/zsh
# exam.sh <validation|exam> <copy of the core>: everything that is decided, in one run. The exam runs once.
# The Mac app and the Windows core must have read the part (libraries.sh).
part=$1 here=${0:A:h}; export CORE_WITH_AGE=$2 OMP_NUM_THREADS=1; cd $VERSO_STUDY/study8
[ $part = exam ] && { [ -e FROZEN ] || { echo "not frozen"; exit 1; }; shasum -a 256 -c FROZEN --quiet || exit 1; [ -e exam-opened ] && { echo "already opened"; exit 1; }; date > exam-opened; }
python3 $here/decide.py alone $part > run-$part-alone.txt 2>&1 &
python3 $here/decide.py with $part mac > run-$part-mac.txt 2>&1 &
python3 $here/decide.py with $part win > run-$part-win.txt 2>&1 &
wait; cat run-$part-alone.txt run-$part-win.txt run-$part-mac.txt
