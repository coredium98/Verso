# Research notes

How the recognition of Verso is studied: what was tried, what works, and what does not. A failed trial is written down like the others, so nobody has to repeat it.

These notes are the raw material of the final research report. Results that were confirmed on a test are in [`../measurements.md`](../measurements.md).

| Notes                                 | Question                                          | State                                 |
| ------------------------------------- | ------------------------------------------------- | ------------------------------------- |
| [Same event](same-event.md)           | Which photos come from the same moment?           | Training. Validation and test closed. |
| [Time of a photo](time-of-a-photo.md) | Which year, age or season, when the date is lost? | First look.                           |

## Method

1. **Write the protocol first**: the question, the people, the measure, and the rule that decides whether to publish. A later change is dated, with what was already known at that moment.
2. **Split by person** before looking at anything: training, validation, test. Nobody is in two parts.
3. **Change one thing at a time.** A clue stays only when the whole gets better, with a 95 % interval of the gain above zero across people. Then try to remove the older ones.
4. **Fit everything inside each fold**, projections and settings too.
5. **Look at the worst mistakes** before inventing a new clue.
6. **Choose the simpler model** when two are equal, and the one that can be explained.
7. **Validation chooses, then everything is frozen.** The test is opened once.
8. **Try it in the real app** before publishing.

## Privacy

- The photos of a study are public and free to use. The working copies are deleted at the end.
- Private photos are never described here: no names, folders, places or counts.

## What a suggestion must do

- Say which clues decided, and how much each one counted.
- Offer several choices when it is not clear.
- Give only what is known. A year alone is a good answer.
- Never invent a place, a date or a name.

## How to write a trial

One line in the table of the study: the question, the result with its interval, and the decision. Say on which part it was measured. Say what could make the number too good.
