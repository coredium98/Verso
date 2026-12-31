# 9. Honest periods for real lives

Written on 2026-12-31, before any photo of the exam was downloaded.

## 1. Why

The exam of study 8 also measured the app of today (1.37.0). With 10 dated photos and the year of birth, its periods hold the true year for 74 % of the photos on Windows and 83 % on a Mac. It aims at 85 %.

What the open data already shows:

- Windows uses the settings of its former face model. They hardly look at the likeness of two faces, so the answer is near the middle of the dated photos. Photos 15 to 25 years away from that middle are right for 12 % on Windows and 71 % on a Mac.
- On a Mac, 4 % of the answers are shorter than 10 years, and 10 % of those are right. The likely cause is the clue "same scene".
- The possible years started 10 years before the oldest dated photo, even when the year of birth is known.

## 2. What can change

`dating.rs` only: the settings of each face model (AuraFace, ArcFace), how far a life spreads around the known photos, how much "same scene" is trusted, and the first possible year. No age read on a face, no new model, no longest period above 40 years.

One change at a time, on training. A change stays when it makes the score better on people that were left out, for the system it is made for.

## 3. People

- **Training**: everyone of studies 7 and 8, whose exams are already open.
- **Exam**: 60 new public figures of Wikimedia Commons, in no other study, photographed during 25 years or more, in 12 different years or more, 9 to 12 photos for each one. Chosen by a fixed draw, without looking at the photos. Opened once.

## 4. Measure

As in studies 2 and 8. Each photo loses its date in turn, in a library of 4 people with 10 dated photos each, three draws. The real core answers, 1.37.0 and the new one, on the same photos. Adults decide; people under 18 are counted apart. Intervals are drawn again by person.

The score is the length of the period, plus 10 for each year that it misses. No answer counts as the whole range of years, the same range for both versions.

## 5. The rule

Windows with AuraFace and a Mac with ArcFace are decided apart. With the year of birth, the new version is published when all of this is true:

1. At least 80 % of its periods hold the true year (85 % is the aim).
2. Its score is better than the one of 1.37.0, with a 95 % interval below zero.
3. For photos 15 years or more from the middle of the dated ones, more of them get a right answer than with 1.37.0.
4. At least 60 % of the photos get an answer.

A system that does not meet the rule keeps its settings of 1.37.0.

## 6. Reported, without deciding

The usual length. The answers shorter than 10 years, and how many are right. The same without the year of birth. Windows with the ArcFace file that a person can add. The groups of the same event on Windows, whose clothes were read at the wrong place until now.

## 7. Limits known in advance

There is one photo for each year, so two photos of one person are never from the same event: "same scene" can only be wrong here. Its use is checked on the photographers of study 6, which have real events. Public figures are not a family.
