# 9. Honest periods for real lives (settings not kept)

**Question.** The periods of 1.37.0 are right less often than they say, above all on Windows and far from the known photos. Can other settings of the same calculation correct this, without becoming useless?

**Answer.** More right answers on Windows, yes. A better tool, not proved. The exam was opened on 2026-12-31 and the rule written before it was not met. **Verso keeps the settings of 1.37.0.** The mistakes found in the code on the way are corrected.

| Exam, adults, with the year of birth | Version | Right  | Right, 15 years or more from the middle | Photos with an answer | Usual length | Score, lower is better |
| ------------------------------------ | ------- | ------ | --------------------------------------- | --------------------- | ------------ | ---------------------- |
| Asked                                |         | 80 %   | more than 1.37.0                        | 60 %                  |              | better, proved         |
| Windows, AuraFace (48 people)        | 1.37.0  | 78.6 % | 24 %                                    | 100 %                 | 33 years     | 50.8                   |
|                                      | New     | 91.1 % | 64 %                                    | 92 %                  | 32 years     | 46.1 (-12.6 to +2.5)   |
| Mac, ArcFace (47 people)             | 1.37.0  | 85.1 % | 51 %                                    | 93 %                  | 31 years     | 45.4                   |
|                                      | New     | 86.6 % | 56 %                                    | 91 %                  | 30 years     | 46.0 (-1.8 to +3.9)    |
| Windows, ArcFace file (50 people)    | 1.37.0  | 88.0 % | 58 %                                    | 95 %                  | 31 years     | 42.5                   |
|                                      | New     | 88.3 % | 60 %                                    | 92 %                  | 30 years     | 43.6 (-0.8 to +3.5)    |

The interval is the one of the difference with 1.37.0. **Answers shorter than 10 years** are rare here, and wrong too often on a Mac: 38 with 1.37.0, 29 % right; 34 with the new settings, 35 % right. Windows gave none, and 7 with the ArcFace file, all wrong. Nearly all come from the clue "same scene", which can only be wrong when each photo is from another year.

**People under 18** are counted apart: 7 photos of 6 people, which is too few to say anything.

## What was learned

- **Why Windows was right less often.** It uses the settings of its former model, which hardly look at the likeness of two faces. The answer stays near the middle of the known photos.
- **AuraFace and both files of ArcFace see people get older in the same way.** One setting would do for all.
- **Portraits hide what real events show.** A change that looked free on portraits cost 6 points of useful answers in folders of a few years. Both are needed.
- **The oldest photos stay out of reach.** When every date is more than 10 years later, no trial found the right year. Letting the years start earlier only made a Mac answer less often, so it was dropped too.
- **Always look at the name of the model.** The Mac was first read by the wrong one, because of the folder where a script was started. The rehearsal had shown it, and nobody looked. [Amendment 10](AMENDMENTS.md).

## Limits

Public figures, not a family. One photo for each year and about 10 dated photos for each person. The Mac was read twice, for the reason above. The score counts a silence as the whole life of the person: this was chosen in study 2, and it weighs a lot in the result of Windows.

## Files

[Protocol](PROTOCOL.md) · [Amendments](AMENDMENTS.md) · [Hashes of the frozen files](results/frozen.txt) · [Photos](photos.csv), without those of people under 18

| Script                                      | What it does                                                  |
| ------------------------------------------- | ------------------------------------------------------------- |
| `find_people.py`, `photos.py`               | Find the people, download and sort the photos                 |
| `tune.py`, `many.py`                        | The settings of a face, and what many dated photos do to them |
| `clues.py`, `scene.py`, `first_year.py`     | How often a clue is right, and the first possible year        |
| `core.py`, `honest_cases.rs`                | Ask the real core, 1.37.0 and the new one                     |
| `freeze.sh`, `read.sh`, `windows_index.rs`  | Freeze, then let Verso itself read the photos                 |
| `exam.py`, `exam_mac.py`                    | The exam, and the Mac read with the right model               |
| `new_settings.patch`                        | The settings that were refused                                |
| `shipped.py`, `old_photos.py`, `clothes.py` | What a new first year or the clothes change                   |
