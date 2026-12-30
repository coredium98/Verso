# What did not go as written

- 2026-12-29 17:03. The first run on the test stopped before Windows. Bug of the measuring script
  (facelib.py, cases): when the last library had fewer than 3 people, it was merged at the wrong
  place, so one library of four people was counted twice and another one was left out. Training and
  validation never had such a small last library. Fixed, and the test was run again with the same
  frozen core (same hash). Nothing else changed. First Mac result, kept in TEST-RUN.txt:
  86 % right, score -25.8 (-34.9 to -16.8).
- 2026-12-29, after the test: the trial in the real app showed that the protocol had left out photos
  kept in a subfolder. In a folder that mixes many years, the folder clue made the period wrong
  (validation: 65 % right instead of 86 %; 1.32.1: 44 %). Fixed on training and validation: a folder counts only
  when 3/4 of its dates are within 5 years of the middle one. The face calculation did not change.
  The test people are measured again only to check the final code, not to choose.
