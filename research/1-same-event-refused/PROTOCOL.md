# Protocol, written on 2026-12-29 before any photo was gathered

Question: can Verso find more photos of the same event, without more mistakes, when a whole
collection is out of order?

## Data

- Public photos of Wikimedia Commons, free licences, 1280 px. The unit is the PHOTOGRAPHER.
- A photographer is the author named on the photo, not only the account that sent it. An author or
  an account already used in 1.32.0 (18 accounts) is excluded everywhere.
- The 14 photographers of the last measure are seen: they only serve for training.
- New photographers: the split is a hash of the name, fixed before looking at the photos:
  below 0.35 training, below 0.60 validation, the rest test. Stop at 40 new photographers.
- One photographer = one collection, never mixed with another one.
- A collection holds up to 8 events (4 to 12 photos each, a random part of the photos that exist)
  and up to 24 photos of other days that belong to no event.
- Truth: a session = photos of one author with less than 3 hours between two of them.
  Same session = same event. Days that differ by 2 or more = another event.
  Same day or next day but another session = not judged: nobody can say.
- Names, dates, GPS and camera are hidden from the model.
- Leak check before the test: no nearly identical photo across the three parts.

## Conditions

- MAIN: every photo in ONE folder, in random order. Neighbors are then together by chance.
- Also: in order; mostly in order (blocks of events shuffled, 20 % of the photos misplaced);
  aged prints (faded, colored, blurred, simulated) out of order.
- Mac clues (Vision, 768 numbers) and Windows clues (core, 96 numbers): two models, two measures.

## Models

- References: 1.31.0 and 1.32.0, unchanged.
- Candidates: logistic regression, and boosted trees, on clues between two photos; each with or
  without a learned projection of the picture fingerprint. Same clustering for all.
- Fitted on TRAINING only. Their own settings: 5-fold cross-validation by photographer in TRAINING.
- Model and thresholds: chosen on VALIDATION only = most links found with at most 8 % of wrong
  links, MAIN condition. When two are within 2 points, the simpler one wins.

## Test

- The test photos are not analyzed before the model, the thresholds and the code are frozen
  (hash of the frozen files written down). Run once. No change afterwards.
- Main numbers: links found, wrong links, over all judged pairs. Also: photos in the wrong group,
  groups without error, number of photographers better / worse.
- 95 % interval: bootstrap over photographers (10 000 draws), paired differences.
- Published as an improvement only if, on MAIN: links found is higher than 1.32.0 (interval above 0) AND wrong links are 10 % or less. Otherwise it is not published, and the user is told.
