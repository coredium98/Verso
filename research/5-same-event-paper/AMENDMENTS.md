# Decisions made after the plan

1. 2026-12-30. Validation and test not read, no model trained. **The goal changes.** The person who asked for Verso does not want an academic paper on Wikimedia Commons. They want Verso to sort and date real family prints well, for their family and for others. The work is now in three parts, one at a time:

   - **Part 1, now**: finish the grouping of events, with the photos already downloaded.
   - Part 2: a shorter period for the year, and clear signs of a season.
   - Part 3: simple questions about a batch of photos, and learning from the photos already dated.

   The formal study of the [protocol](PROTOCOL.md) is **paused**. What was built against leaks is kept.

2. 2026-12-30. **Condition 3 of the rule**, chosen by the same person before validation and test were opened: in a mixed folder, making fewer mistakes matters more. "No clear loss of links" is removed. What stays is "not more wrong links than Verso today".

3. 2026-12-30. **The photos of the family prints.** One collection from another family stays closed for the last exam. A small batch of the owner's own scans serves to adjust Verso to paper, so it can no longer prove anything. Nothing about them is published without agreement.

4. 2026-12-30. **Plan of part 1, written before any measure.**

   **People.** No new search. Training: the 71 of study 3 and 10 photographers of people that were ready and never measured, 81 in all. Exam: the 12 of validation and the 32 of test together, 44 people, opened once. Nothing is chosen on them. None of them mostly photographs people, so the exam says little about faces.

   **Starting point.** The model of study 3, with the black-and-white part corrected. Each photo is turned to gray with a chance of 3 in 10, whatever its event. The model is no longer told that one photo or both are gray. The colors of a pair become neutral as soon as one of the two is gray.

   **Four trials, one at a time, against this starting point:**

   | Trial                    | What it is                                                                                                                                                                                                         |
   | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
   | Place alone              | Only the place in the folder, without any picture, then with the check that the folder looks in order                                                                                                              |
   | Breaks between neighbors | For two photos, the least alike pair of neighbors that stands between them in the folder. Counted only as much as the folder looks in order                                                                        |
   | Same face, other clothes | The same person in other clothes, and in the same clothes, with their products with the picture and with the place. Not used when one of the photos is gray. Judged on the photographers of people                 |
   | SCAN                     | Another way to make the groups. A line joins two photos above the threshold. A photo is at the center of a group when 3 photos, itself included, share at least 0.7 of its lines. These two settings are not tuned |

   **A clue is kept** when it brings 0.005 or more on pairs, mixed or by date, with the whole 95 % interval above zero, no clear loss in the other order, and no clear loss of links by date on the groups. **SCAN is kept** when it finds 2 points more links by date, with the whole interval above zero. If the final model does not clearly find more links by date than the place alone, the place alone is taken: it is simpler.

   **Threshold.** As in section 7 of the protocol, at most 8 % of wrong links on training. 7 % and 6 % are also computed, and the one with the best chance to pass is taken.

   **Leaks.** Shuffled answers, in color and in gray, must fall back to chance within 0.02. Whether both photos are gray, alone, must be at chance within 0.02.

   **Going on.** People of training are drawn at random, 44 at a time. If the rule is met less than 80 times in 100, the exam stays closed, Verso does not change, and the result is written.
