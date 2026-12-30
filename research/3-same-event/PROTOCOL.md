# Second study of "same event", written on 2026-12-29 before any new photographer was chosen

Question: what tells that photos come from one event, and can Verso find more of them with at most
10 % of wrong links, when the collection is out of order?

## People

- Unit: the photographer. One photographer = one collection, never mixed.
- The 40 photographers of the first study were all opened. They only serve for TRAINING now.
- New photographers: stop at 60. Every author and account used before is excluded. The split is a
  hash of the name, fixed now: below 0.30 training, below 0.55 validation, the rest test.
- Lesson of the first study: 7 people in validation were too few and had no hard case. Now about 15.
- Lesson: the mistakes come from the same place on another day. When a photographer went back to a
  place (two sessions on days that differ by 2 or more, less than 1 km apart), up to half of the
  events are taken among these returns. This is also what a family does at home.
- Otherwise as before: up to 8 events of 4 to 12 photos, up to 24 single photos of other days,
  session = less than 3 hours between two photos, days that differ by 2 or more = another event,
  the rest is not judged. Names, dates, GPS and camera are hidden from the model.

## Clues to study (TRAINING only)

Each one alone, then removed from the whole, with cross-validation by photographer:
picture as a whole; background without the people; same small details in two pictures; number of
people and how big they are; same people; clothes; colors; light and time of day, weather; objects
and words; indoors or outdoors; look of the print; neighbors in the folder.
Reported apart: links inside one place on different days, which is the hard case.

## Models and choice

- Pairs then groups. Logistic and boosted trees; then groups judged as a whole.
- Anything learned, also a projection, is fitted inside each fold.
- Chosen on VALIDATION only: most links found with at most 8 % of wrong links, for the threshold
  and every higher one, and at most 8 % when each photographer counts the same.
- Two models within 2 points: the simpler one. A new clue stays only if it helps on validation.
- Mac and Windows apart.

## Test

- Not analyzed before everything is frozen. Run once.
- Published only if, in mixed collections, more links than 1.32.0 (95 % interval above 0, bootstrap
  over photographers) AND at most 10 % of wrong links. Otherwise the user is told, and it stays out.
- Also reported: in order, mostly in order, 30 % dated, aged prints, collections with people,
  returns to the same place, and the share of photographers with more than 10 % of wrong links.
- Photos and face prints are deleted afterwards.
