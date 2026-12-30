# Protocol: photos of the same event, without dates

**Draft of 2026-12-29. Nothing in it has been measured.** It starts when the person who asked for Verso agrees with the hypothesis. After that, every change is written in `AMENDMENTS.md` with its date and what was known at that moment.

It replaces [study 3](../3-same-event/README.md), which stopped on training. The validation and test photos of study 3 were never analyzed, so they serve here. What each paper brought is in [the papers](../papers/README.md).

## 1. The question

**Main hypothesis (H1).** When a folder has kept its order but lost its dates, a model trained on other people finds more photos of the same event than Verso does today, with at most 10 % of wrong links.

**The opposite (H0).** It does not find more, or more than 10 % of its links are wrong.

| Next questions                                                                                    | Why                                                                              |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **H2.** Do the pictures add something to the place in the folder alone?                           | With the best method of Cooper 2005, pictures add nothing to time                |
| **H3.** In a mixed folder, does the model find more links than Verso today?                       | Study 3 saw no gain. The answer is probably no, and it will be shown next to H1. |
| **H4.** Which clues help? Faces, clothes, objects, background, light, colors, number of people... | Study 3 refused many of them, in conditions that were not good enough            |

**Who it is about.** Family collections, and scanned prints most of all. The photos of this study are public ones from Wikimedia Commons, so a success only speaks for photographers like these. One private collection is the last exam, and nothing about it is published without its owner's agreement.

**What we already know.** H1 was written after seeing the training results of study 3. It is a guess to be confirmed on people that nobody has looked at, not a discovery.

## 2. Words

- **Event**: photos of one author with less than 3 hours between two of them. Days that differ by 2 or more are other events. The rest is not judged.
- **Link**: two photos of the same event. **Found**: the share of the true links that the groups contain. **Wrong**: the share of the proposed links that are false.
- **By date**: the photos follow their true date, but the model does not see it. **Mostly in order**: whole events are moved around. **Mixed**: shuffled.
- **Pairs**: the average precision on pairs of photos, one value for each photographer, then the mean. Chance is 0.069.

## 3. What was already tried

51 trials and checks were made in study 3, all on training. They are in [experiments.csv](../experiments.csv), 3-01 to 3-51.

**The model at the end of study 3**, on 71 photographers, with a threshold chosen without the people it is applied to:

| Order           | Verso today: found / wrong | Model: found / wrong |
| --------------- | -------------------------- | -------------------- |
| Mixed           | 4.3 % / 19.6 %             | 3.8 % / 9.9 %        |
| Mostly in order | 9.6 % / 10.6 %             | 13.3 % / 5.4 %       |
| By date         | 14.3 % / 12.8 %            | 30.1 % / 10.1 %      |

**What is done with each trial:**

| Tried                                                | What was seen                                       | Can it be trusted?                                                | Now                           |
| ---------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------- |
| Place in the folder                                  | Removing it costs 0.254 by date, nothing when mixed | Yes. But it was never tried alone against the whole model.        | Becomes a comparison (H2)     |
| Colors, small details, learned projection            | Removing each one costs 0.001 to 0.018              | Mostly. Chosen on the people they are reported on.                | Removed again, section 6      |
| Products of two clues                                | Removing them costs 0.025 by date                   | Same                                                              | Removed again                 |
| Black and white                                      | With gray photos, removing this part costs 0.034    | Same. The gray is made by a computer.                             | Removed again                 |
| Faces                                                | Worse on 12 photographers of people: -0.024 mixed   | **No.** Few people, and the easy order                            | Added again                   |
| Clothes, number and size of people, faces of one age | No gain                                             | **No.** Same reasons                                              | Added again                   |
| Background, objects, light, shape, colors on people  | None passed alone                                   | **No.** Added on top of DINOv2, which the model no longer has     | Added again                   |
| DINOv2, a stronger picture model                     | Better on pairs, by 0.012. No gain seen on groups.  | **Not enough.** No interval on groups                             | Added again                   |
| Place and person together                            | No gain                                             | **No.** Same reasons as faces                                     | Comes with the products       |
| One model for each question, then a judge            | Same as one model                                   | Yes, on 71 people                                                 | Not tried again               |
| Trees, products of three                             | Nothing clear on groups, worse when mixed for trees | Partly: the easy order. But they are hard to explain to a person. | Not tried again               |
| More weight on hard examples                         | -0.004                                              | Partly: the easy order                                            | Not tried again               |
| Matching small parts, rank, unusual likeness         | Nothing clear                                       | Partly: 25 or 59 people                                           | Not tried again               |
| Learning from photos already identified              | Better, up to 0.032 in the easy order               | Partly: the easy order                                            | Another study, after this one |
| More photos for each person                          | Better: 0.763, 0.798, 0.814                         | Partly: a thinner folder also breaks the order                    | New collections are larger    |

"The easy order" is a mistake that was found on the way: the photos "in order" had each event in one block, with all the photos alone at the end.

**The mistakes that were made, and what prevents them here:**

| Mistake in study 3                                                           | What it did                                                                     | Here                                              |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------- |
| The easy order gave the answer away                                          | With the best threshold of each order, it said 42 % found instead of about 30 % | Only the true order is used for "by date"         |
| The model was told which photos were gray                                    | The task was too easy                                                           | The picture itself decides                        |
| The gray copy of a collection was in one half, and the original in the other | A good correction looked harmful                                                | All the copies of a person stay together          |
| All the photographers of people went to training                             | The test could not say if faces help                                            | They are split like the others, section 4         |
| Clues were added, refused and changed as the work went on                    | Nobody can say how many gains are luck                                          | One list, tested once, corrected for their number |
| "It does not help" was said without checking that the test could see help    | A useful clue may have been refused                                             | False clues with a known answer, section 6        |
| The threshold jumped to 0.96 for one way to split the people                 | Almost nothing was found                                                        | A steadier way, section 7                         |

A leak usually makes a clue look better than it is, so it does not explain most of the failures. Few people, few faces and a wrong comparison are more likely. The gray copies are the exception: there, a leak hid a gain.

## 4. The people

The unit is the photographer. One photographer is never in two parts.

| Part       | From study 3                                               | New photographers of people | Expected |
| ---------- | ---------------------------------------------------------- | --------------------------- | -------- |
| Training   | 71, of whom 12 photograph people and were already measured | about 8                     | about 79 |
| Validation | 12                                                         | about 7                     | about 19 |
| Test       | 32                                                         | about 13                    | about 45 |

- The new photographers of people are those that were never measured. 10 are ready, and the search goes on until there are 28. If fewer can be found, the study goes on with those found, and says so.
- The split is the one of study 3: the same hash of the name, below 0.30 training, below 0.55 validation, the rest test. It is computed before the model reads any photo.
- A photographer of people is kept when at least 4 of 8 photos drawn at random show a person. This looks at the subject of the photos, never at the events.
- Photos that cannot be opened are left out and counted, for each part.

**Is it enough?** On the 71 of training, the gain by date had an interval of about 4 points on each side. With 45 people it should be about 5. The study can then see a gain of about 7 points or more, 8 times out of 10. It cannot prove that the wrong links are below 10 %: their interval will also be about 5 points on each side. It will be shown, and the rule uses the value itself.

## 5. What is compared

| Name                    | What it is                                                             |
| ----------------------- | ---------------------------------------------------------------------- |
| Chance                  | Random answers                                                         |
| Verso today             | The calculation of 1.32.0, which is still in the app, as it is shipped |
| Place in the folder     | Our model with this single clue. **New.**                              |
| Pictures alone          | Our model without the place in the folder                              |
| The model of study 3    | [As described](../3-same-event/MODEL.md), nothing changed              |
| The model of this study | The same, with the clues that pass section 6                           |

All ours are logistic regressions on pairs, with products of two clues and `C = 0.01`, then average-linkage groups of 3 photos or more. Becker 2010 found no clear difference between this and a support vector machine, and its answer can be explained to a person. Each of ours gets its own threshold, chosen in the same way.

## 6. Each clue, tested the same way (training only)

Every clue that was refused is added to the model of study 3. Every clue that was kept is removed from it. Same folds, same photographers, mixed and by date.

- **Added**: background, objects, number and size of people, colors on people, light, shape of the photo, faces, clothes, faces of the same age, DINOv2 on the whole picture, DINOv2 on the details. Each one comes with its products with the picture and with the place in the folder.
- **Removed**: colors, details, learned projection, products, place in the folder, black and white.
- Faces, clothes and age are judged on the photographers of people, on pairs where both photos show a face. Elsewhere there is almost nothing to see.

**Is the test itself good?** Two kinds of false clues go through the same path:

- pure noise, which must not help;
- noise with a little of the true answer inside, at three strengths (0.55, 0.60 and 0.70, where 0.50 is chance). The one at 0.60 must be found.

If noise helps, or if the clue at 0.60 is missed, the method cannot see on this group of photos. The answer is then "not settled" for all the clues judged there.

**Verdict for each clue.** The gain is measured on pairs, one value for each photographer. The test flips the sign of the differences at random 10,000 times. Many clues are tried, so the values are corrected with the method of Holm.

| Verdict      | When                                                                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Helps        | In one order at least, a gain of 0.005 or more with a corrected p below 0.05. In the other, no loss whose whole 95 % interval is below zero. |
| Useless here | The whole 95 % interval is below 0.005 in both orders                                                                                        |
| Not settled  | Anything else. It is written as such, never as a failure.                                                                                    |

The clues that help are added together, then each one is removed in turn. One that no longer brings anything leaves. DINOv2 weighs 88 MB in the app, so it must also find at least 2 points more links on the groups.

## 7. The threshold

1. Draw the photographers again at random, with replacement, 1,000 times.
2. Each time, take the lowest threshold that keeps at most 8 % of wrong links in the three orders.
3. Keep the middle value of the 1,000.

It is tried first on training, with six ways to split the people. If the thresholds differ by more than 0.05, another way is written in an amendment **before** validation is opened. Then it is used once, on validation. The limit is 8 % there, to leave a margin for the 10 % of the test.

## 8. No leak

The eight types of Kapoor and Narayanan, and what is done about each one.

| Type                                      | What is done                                                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| No test set                               | The test is opened once, after the freeze                                                                                     |
| Preparation computed on training and test | Scales and projections are fitted inside each fold, on training people only                                                   |
| Clues chosen on training and test         | Clues are chosen on training, the threshold on validation                                                                     |
| Duplicates                                | Before the test is scored, its pictures are compared with those of training and validation. Duplicates are left out, counted. |
| A clue that gives the answer away         | The date, the GPS position, the camera and the file name are removed or changed. The clues must stay exactly the same.        |
| Future used to predict the past           | Does not apply: no date is predicted                                                                                          |
| Training and test not independent         | Split by photographer, and every copy of a collection stays with its original                                                 |
| Test people unlike the real ones          | Partly true. Photographers of people are now in the test and shown apart. The private exam is for this.                       |

**Two gates.** Before validation, and again before the test:

- with shuffled answers, the score on training must fall back to chance, within 0.02;
- the check with changed dates and names must pass.

If one fails, everything stops until the cause is found.

The photos "by date" are sorted with their true time. This is the situation that is tested, a roll or an album that kept its order, and not a leak. But it is a perfect order. Real folders are between "by date" and "mostly in order", so both are always shown.

## 9. The order of the work

1. Finish the search for photographers, split them, publish the list.
2. Training: the false clues, each clue, the final model, the threshold method.
3. First gate. Then validation: the threshold, once.
4. If, on validation, the model does not find more links by date than Verso today, or passes 10 % of wrong links, the study stops. H1 is not confirmed, and the test stays closed for a later study.
5. Freeze: code, model, thresholds and lists get a fingerprint in the repository. Second gate.
6. The test, once.
7. The private exam, once.
8. The paper, whatever the result.

## 10. The decision, on the test

H1 is confirmed when the three conditions are met. The person who asked for Verso accepted this rule on 2026-12-29, before validation and test were opened.

1. At most 10 % of wrong links by date, mostly in order, and mixed.
2. By date, more links than Verso today: the whole 95 % interval of the gain is above zero.
3. Mixed, not more wrong links than Verso today, and no clear loss of links.

If one is missing, H1 is **not confirmed**, the app does not change, and the paper says so.

H2 is confirmed when, by date, the final model finds more links than the place in the folder alone, with the whole interval above zero. If H1 is confirmed and H2 is not, the simpler model with the place alone becomes the candidate for the app. It has to meet the same three conditions.

**Intervals**: photographers drawn again 10,000 times, 95 %. Two models are always compared on the same people.

**Also shown, without deciding anything:**

- NMI and B-Cubed, to compare with the other papers. NMI can stay high when groups are cut too small, so it never decides.
- The score on pairs.
- The share of photographers with more than 10 % of wrong links, and of those for whom nothing is found.
- Photographers of people apart from the others.
- Photos turned to black and white.
- Larger folders: the collections of four people put in one pile.
- Returns to the same place on another day.

## 11. What it will not say

- Nothing on Windows, whose picture prints are different.
- Nothing certain on scanned prints or on folders of thousands of photos.
- Nothing certain on long multi-scene events: our events have 4 to 20 photos, whereas personal albums in Bossard 2013 average 54 to 190 photos across several sub-events.
- Nothing on differences between groups of people. Skin tone, age and gender are not recorded.
- A photo turned to gray by a computer is not an old print.

## 12. What REFORMS asks

| Part of REFORMS            | Where                                                            |
| -------------------------- | ---------------------------------------------------------------- |
| 1. Goals                   | Section 1                                                        |
| 2. Can it be repeated      | [Setup](../README.md#repeat-it), code and results in this folder |
| 3. Data                    | Section 4, and [the photos](../DATA.md)                          |
| 4. Preparation of the data | Section 4, and the flow of the photos in the paper               |
| 5. Models and comparisons  | Sections 5, 6 and 7                                              |
| 6. Leaks                   | Section 8                                                        |
| 7. Measures and doubt      | Sections 6 and 10                                                |
| 8. Limits                  | Section 11                                                       |

## 13. The paper

Summary, introduction, related work, data, method, results, what failed, limits, how to repeat it. The results of H1 to H4 appear in this order, confirmed or not, with the number of trials that were made.
