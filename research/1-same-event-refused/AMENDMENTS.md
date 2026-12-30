# Amendments, written on 2026-12-29 before any validation or test photo was analyzed

1. The core now keeps two color palettes of each photo (as they are, and with fading and tint
   removed). They were tried on TRAINING photos only. Clues kept: 11, listed in `feats.py`.
2. Threshold rule made stricter: the chosen threshold and every higher one must stay at 8 % of
   wrong links or less on VALIDATION (MAIN), so that a lucky value is not picked.
3. Each candidate is fitted with and without aged copies of the TRAINING photos. Among candidates
   within 2 points of the best: first logistic before trees, then without projection, then with
   aged copies (old prints are what Verso is for).
4. Extra result, fixed now: the same numbers on the test collections where at least a third of the
   photos show people (word "people" or a face). It does not replace the main result.
5. The rule for the paper border (-1) is not learned: public photos have no border. It is part of
   the frozen core.
6. Listing requests bring 500 photos instead of 50. The rules to choose photographers and photos
   did not change.

## Added on 2026-12-29 after reading earlier studies, still before any validation or test photo was analyzed

7. New condition "some dated": same single folder in random order, but 30 % of the photos, chosen at
   random, keep their real day. It answers: does it help when a part of the collection is already
   identified? Reported next to "nothing dated" for the same photographers and the same order:
   a) links with at least one photo without a date, b) links between two photos without a date
   (they can only gain through the others). Two dated photos are never counted: the date alone
   gives the answer. It is not a rule for publishing, and it does not change the choice of the model.
8. The weight of a shared day (+5) and of a shared month (+0.5) are set by hand, not learned. They
   may only be changed on TRAINING photographers.
9. Clue study: each clue removed in turn, and each clue alone, by cross-validation on TRAINING only.
   It is reported, and it does not change the choice of the model after validation.

## Added on 2026-12-29 after training and validation, before any test photo was analyzed

10. Stricter threshold. On VALIDATION the first choice (0.68) kept 6.7 % of wrong links on MAIN, but
    13.8 % when the photos are in order, where 1.32.0 makes 5.0 %. The threshold must now keep
    8 % or less on MAIN and 10 % or less in the two other orders, for itself and every higher one.
    The model chosen on validation does not change: logistic, no projection, no aged copies.
11. The border weight stays at -1 as written in 5, also when the threshold is chosen.
12. Mac and Windows are decided apart, each on its own test numbers. On Windows the rule of the
    protocol stands. If it fails there, but the share of wrong links is lower than in 1.32.0 (95 %
    interval of the difference below 0), the new model may replace the old one as a CORRECTION
    (fewer wrong groups), and it is said plainly that it does not find more.
13. Seen on validation and worth keeping: learned projections reach 0.72 in cross-validation inside
    training and 0.44 on new photographers. They were fitted once on all of training, so their
    cross-validation leaked. Only validation counts for them. They were not chosen.
