# Same event

**Question.** Which photos of a folder come from the same moment, without any date?

**State on 2026-12-29.** Everything below was measured on training, with cross-validation by photographer. Validation and test are not opened yet, and nothing here is in the app. The first study, refused on its test, is in [`../measurements.md`](../measurements.md).

## People

| Part                              | Photographers | Use        |
| --------------------------------- | ------------- | ---------- |
| Photographers of the first study  | 40            | Training   |
| New                               | 19            | Training   |
| New, who mostly photograph people | 12, 40 wanted | Training   |
| New                               | 12            | Validation |
| New                               | 32            | Test       |

Up to half of the events of the new photographers are returns to the same place on another day, because the first model failed on them.

## Rule to publish

Decided before validation and test were opened. The three conditions are needed:

1. at most 10 % of wrong links when the photos are mixed, mostly in order, and in order;
2. clearly more links than the app of today when the photos are in order;
3. not worse than the app of today when they are mixed.

The first rule asked for clearly more links in mixed collections. It was changed after training showed that the gain is in the order of the photos, and before any validation.

## Where it stands

Links found / wrong links, on 59 photographers:

| Order of the photos | App of today (1.32.0) | New model, no product | New model, products of two clues |
| ------------------- | --------------------- | --------------------- | -------------------------------- |
| Mixed               | 3.9 % / 15.5 %        | 4.4 % / 9.6 %         | 4.3 %, at most 10 % wrong        |
| Mostly in order     | 8.8 % / 7.2 %         | 12.1 % / 6.0 %        | 20.1 %, at most 10 % wrong       |
| In order            | 13.8 % / 5.9 %        | 32.7 % / 9.6 %        | 42.1 %, at most 10 % wrong       |

The thresholds were chosen on the same photographers, so the new figures are too good. In the last column, each order has its own best threshold, which makes them better still. The app will have one threshold.

## What helps

"Pairs" is the average precision on pairs of photos, one value for each photographer.

| Trial                                                        | Result                                                                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Colors, added to the picture                                 | Pairs +0.025 (0.018 to 0.032)                                                  |
| Small details of the place                                   | Pairs +0.005 (0.001 to 0.009)                                                  |
| Learned projection: what changes inside an event counts less | Pairs +0.009 (0.006 to 0.013)                                                  |
| Products of two clues                                        | In order, pairs +0.031 (0.022 to 0.039). Mixed: no change.                     |
| Light adjustment to the answers of a person, 30 % known      | Pairs +0.001 mixed, +0.014 in order                                            |
| Leaning on the photos that are already identified            | Pairs +0.009 mixed, +0.019 in order                                            |
| More photos for each person: a quarter, half, all            | In order, pairs 0.763, 0.798, 0.814. Part of it may come from the way to test. |

## What does not help

| Trial                                               | Result                                                                        |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| Faces                                               | Worse on the 12 photographers of people: pairs -0.024 mixed, -0.010 in order  |
| Clothes, number and size of people, face of one age | No gain, also on photographers of people                                      |
| Place and person together                           | No gain                                                                       |
| DINOv2, a stronger picture model (88 MB)            | Better alone on pairs (0.457 against 0.427), nothing more on the final groups |
| Stacking: one model for each question, then a judge | Same as one model (0.480 against 0.480). A plain average is worse: 0.469.     |
| More weight on hard examples                        | Pairs -0.004, no clear gain on groups                                         |
| Same object, by matching small parts                | Pairs +0.003 (-0.001 to 0.007), not kept                                      |
| Rank, unusual likeness, subject against place       | No clear gain                                                                 |
| Products of three clues, decision trees             | No clear gain on groups. Trees are worse in mixed collections.                |
| Strong adjustment to the answers of a person        | Pairs -0.025 mixed                                                            |
| More photographers of the same kind                 | Flat from 10                                                                  |
| More photographers of people: 0, 6, 11              | Pairs +0.004 mixed, not clear in order                                        |

## What the mistakes say

The 15 worst ones are of two kinds: the same place on another day, and the same kind of thing somewhere else (two planes, two cranes). For the first kind, a person would often be wrong too.

The same people come back at most events of a family. This may be why a face says who is there and not which event it is.

## Limits

- Public photos show places and things more than people. Verso reads a face on 7 % and 11 % of the photos of the first two groups, and on 44 % for the photographers of people.
- Collections have about 65 photos. A real one has hundreds or thousands, with more chances to be wrong.
- No scanned prints.
- Windows was not measured in this study.

## Still to try

- Color and black-and-white photos of one event. Black and white does not prove that a photo is old.
- Larger collections, with up to 16 events for each person.
- The same people in the same year.
