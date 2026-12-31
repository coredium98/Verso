# 8. The age of a face (not kept)

**Question.** Someone is named in a photo without a date, and Verso knows the year of birth. Does the age that the face shows make the period shorter, without being wrong more often?

**Answer.** Shorter, yes. As often right, no. The exam was opened once, on 2026-12-31, and the rule written before it was not met on Windows nor on a Mac. **Nothing of this is in the app.**

| Exam, adults                 |                          | Right | Usual length | Photos with an answer |
| ---------------------------- | ------------------------ | ----- | ------------ | --------------------- |
| No dated photo of the person | Asked                    | 80 %  | 25 years     | 50 %                  |
|                              | Windows, SigLIP 2        | 75 %  | 23 years     | 86 %                  |
|                              | Mac, Apple Vision        | 74 %  | 26 years     | 55 %                  |
| Up to 10 dated photos        | Windows, 1.37.0          | 74 %  | 31 years     | 100 %                 |
|                              | Windows, 1.37.0 with age | 71 %  | 21 years     | 97 %                  |
|                              | Mac, 1.37.0              | 83 %  | 31 years     | 97 %                  |
|                              | Mac, 1.37.0 with age     | 82 %  | 27 years     | 97 %                  |

100 people for the first case. 55 people on Windows and 49 on a Mac for the second. Every line, with intervals: [exam](results/exam.txt). The verdict, point by point: [amendment 17](AMENDMENTS.md).

**People under 18** are counted apart: 51 photos of 31 people without any dated photo, right for 80 % on Windows and 81 % on a Mac. 36 of them are 13 to 17, so this says nothing of small children.

## What was learned

- **A print that recognizes people does not see age.** AuraFace and ArcFace looked precise, because each age of the collection had its kind of people. When the same person gets 10 years older, they add 1 year. SigLIP 2 and Apple Vision add 6 to 8.
- **The time of the photo is read as an age.** Young people on old photos look too old, and those on recent photos too young. True ages on old photos reduce it, and giving them more weight only moves the mistake to others.
- **With the hair around the face the error is smaller, for a bad reason**: with the face hidden, the model still knows much.
- **Training people were too easy.** Each one was left out before being estimated, and still 89 % of right periods became 75 % on new people, photographed during a whole life. The 18 people of the check had said it: 71 %.
- **The app of today is less right than it says**, on new people: 74 % on Windows and 83 % on a Mac, for 85 % aimed at.

## Limits

Public figures, not a family. On photos of groups, the face that comes back is sometimes somebody else, and it counts as a mistake. Several people on one photo could not be measured. The words of SigLIP 2 and the correction for one person were tried on training and brought nothing clear.

## Files

[Protocol](PROTOCOL.md) · [Amendments](AMENDMENTS.md) · [Hashes of the frozen files](results/frozen.txt) · [Photos](photos.csv), without those of people under 18

| Script                                                  | What it does                                              |
| ------------------------------------------------------- | --------------------------------------------------------- |
| `find_people.py`, `fetch.py`                            | Find the people, download the photos                      |
| `read_known.py`, `write_faces.py`, `vision_print.swift` | Find the face of the person, cut it, read it              |
| `age.py`                                                | From the print to how likely each age is                  |
| `learn.py`, `learn_old.py`, `last.py`, `margins.py`     | The trials on training                                    |
| `libraries.py`, `libraries.sh`, `windows_index.rs`      | Let Verso itself read the photos                          |
| `age_clue.patch`, `dating_with_age.rs`, `decide.py`     | The real core, with and without the age, and the decision |
| `exam.sh`                                               | The single run                                            |
