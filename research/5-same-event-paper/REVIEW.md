# The second outside review

On 2026-12-30, another model (Antigravity) read the draft of the [protocol](PROTOCOL.md), the code of study 3 and the papers. It was asked to contest the plan and to say what is good in it. Its verdict: correct first, then start.

Each remark was checked in the code, in the papers, or by counting again the predictions that study 3 had saved ([script](code/review.py), [result](results/review.txt)). Training photographers only. No model was trained, and validation and test stay closed.

## What it finds good, and we keep

The split by photographer, the closed validation and test, everything fitted inside each fold, the comparison with the place in the folder alone, the false clues, the failures that are written down, and one private exam at the end.

## What was right

| Remark                                                     | What we checked                                                              | What changed                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| The gray copies give a part of the answer away             | True. "Both are gray": 15.8 % of the pairs of one event, 7.4 % of the others | Each photo is turned on its own. Two new checks before validation. The gain of study 3 is marked as not to be trusted. |
| The threshold is chosen and judged on the same 19 people   | True                                                                         | It is chosen on training. Validation only says yes or no.                                                              |
| A good model can fail by bad luck                          | True, and worse than it said, see below                                      | The chance to pass is computed before validation is opened                                                             |
| When mixed, the interval is about 9 points, not 5          | True                                                                         | Section 4                                                                                                              |
| The place alone looks at the pictures                      | True: they tell if the folder is in order                                    | Two versions, with and without                                                                                         |
| Links between two days in a row are never counted as wrong | True. By date, 9.8 % would become 12.5 %                                     | Always shown                                                                                                           |
| A few people make most of the wrong links                  | True: when mixed, 3 people out of 71 make 83 % of them                       | Errors by photo and by person are shown too                                                                            |
| "Mostly in order" also moves single photos                 | True, one out of five                                                        | Section 2                                                                                                              |
| Same clues, same 71 people                                 | True                                                                         | The values of these clues only describe                                                                                |
| Too few photographers of people to judge faces             | True: about 0.04 is needed, and the gain is likely smaller                   | Judged apart, and "not settled" is said to be likely                                                                   |
| Compare with the breaks between pictures, and try SCAN     | Reasonable, and in the papers                                                | Section 5                                                                                                              |
| The same face in other clothes, and long events            | Reasonable. The app already uses the first one                               | Two new clues in section 6                                                                                             |

## What was wrong, or only half right

| Remark                                                                        | What we found                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learn then Test must replace our way to choose                                | It is a good method, but not the cure. With 19 people it finds no threshold in 25 cases out of 100. With 79 people it does no better overall than a simple rule. More people is what helps. |
| The results of training are flattered because 40 people are easier            | Half right. More links are found for them (36.8 % against 24.5 %), but they also have more wrong links (11.2 % against 9.6 %).                                                              |
| The jump to 0.96 comes from 2 or 3 people with 33 % of wrong links on average | The idea is right, not the figures: 5 people have a group, and 11.1 % of all their links are wrong.                                                                                         |
| SCAN gets 0.516 and 0.368 with photos of no event                             | These are the figures of the other method, QCA. SCAN gets 0.482 and 0.342.                                                                                                                  |

## What was not kept

- **FINCH.** It works without a threshold, and a threshold is how the wrong links stay low.
- **Verso today, with the check that the folder is in order.** The two versions of the place alone answer the same question.
- **Another threshold for mixed folders.** Wrong links are at the limit both when mixed and by date, so it would not solve the problem.
- **Counting errors by photo to decide.** It is easier to pass than the rule that was accepted. It is shown, and does not decide.
- **Photos from Flickr, and collections of 300 to 2,000 photos.** Useful, but for later: this would be another set of people.
- **Two private families, one to learn from and one for the exam.** There is only one, and it is for the exam. So clues made for prints, such as borders or a printed date, wait.

## What the review did not see

With the model of study 3, the rule to publish passes only about **23 times in 100**, even if new people are just like those of training. Condition 3 asks for few wrong links in a mixed folder, and also for no loss of links. To make fewer mistakes, the model stays silent more often, so it loses links. Without the second half of this condition, the same model passes 59 times in 100.

Two things follow:

1. The model has to get better on training before validation is opened. Section 7 asks for a chance of 80 in 100.
2. The person who asked for Verso had to say what matters in a mixed folder: making fewer mistakes, or not losing any link. The answer, the same day: fewer mistakes. See [the decisions](AMENDMENTS.md).
