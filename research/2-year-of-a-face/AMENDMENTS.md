# Amendments, written on 2026-12-29 after a first look at training, before any test photo was analyzed

1. "Exactly one face" left 58 of 285 training photos: public figures are often with other people.
   Now the face of the person is the one that comes back: the face that is the closest, on average,
   to its best match in every other photo of the person starts the group; then each photo gives its
   face with the best likeness to that group. Kept at 0.15 or more when the photo has one face, at
   0.35 or more when it has several (another person must not be taken for this one). The year is not
   looked at. This keeps faces that the model can recognize: in Verso the user names them, so the
   real result can be a little lower. The other faces of the photo stay without a name.
2. Birth year, conditions, scores and rules for publishing do not change.
3. Second set, written before the test was analyzed. Candidates: votes, smooth years (gp), gp with a
   learned direction of ageing, and "years only" (no face) to check that faces help beyond wider
   periods. Chosen on validation: gp, confidence 0.85, longest period 40 years, fitted on training
   with 5 % of wrong dates. The people clue of one person is left out when the face clue exists.
4. A simulated family (166 photos for each person) showed that gp becomes too sure with many photos
   or wrong dates. The public figures have at most 24 photos and cannot show it. Noise is raised by 4 years.
5. Secondary condition added: 5 % of the dates replaced by 2019, the date of a scan.
6. Mac and Windows are decided apart, each on "10 dated", with the rule of the protocol:
   score better than 1.32.1 with a 95 % interval below 0, and at least 75 % of the periods right.
7. Validation has 7 people on Mac and 4 on Windows: its numbers are not precise.
