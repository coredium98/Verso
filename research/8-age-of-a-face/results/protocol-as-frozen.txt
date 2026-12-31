# Protocol: the year of a photo from the age of a face

**Written on 2026-12-30, before any age was computed and before any new photo was gathered.** Every later decision goes to `AMENDMENTS.md`, with what was known at that moment.

## 1. The question

Someone is named in a photo without a date, and Verso knows the year of birth. Can the age that the face shows make the period **shorter, without being wrong more often**?

Only the models that Verso already uses are allowed. What is learned here is a small table of numbers, under 1 MB, on top of them.

| System  | Print of the face, already stored | One more reading for each face                   |
| ------- | --------------------------------- | ------------------------------------------------ |
| Mac     | ArcFace                           | Picture print of Apple Vision, on the face       |
| Windows | AuraFace                          | SigLIP 2, on the face, and its words for the ages |

The print of the whole photo is stored too, but it says little about one face. On a Mac, Apple Vision is tried without ArcFace first, so that the result does not depend on a model with an unclear license. Apple Vision has no words, so the words are for Windows only.

## 2. What is already known

- With 10 dated photos of someone, a Mac gives a period of 34 years that is right 85 % of the time ([study 2](../2-year-of-a-face/README.md)). Knowing the year of birth changes almost nothing today: it only removes the years before it.
- Without any dated photo of the person, Verso gives no period from the face.
- For the best of the six programs measured by [NIST in 2024](https://nvlpubs.nist.gov/nistpubs/ir/2024/NIST.IR.8525.pdf), on visa photos (table 20, incode-000), the mean error is 1.3 years at 7, 3.5 years at 20 and 4.0 years at 35. So children are much easier, and 20 is hardly easier than 35. A small table on top of a general model should do worse, on worse photos.

## 3. Photos

| Source                                                        | Age                                                   | Serves for                                  |
| ------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------- |
| The 87 people of study 7                                      | True                                                  | Training only. They were seen.              |
| [FairFace](https://github.com/joojs/fairface), CC BY 4.0      | Judged by people, in ranges of about 10 years         | Training only. Nobody is identified in it.  |
| New public figures of Wikimedia Commons, with photos by year  | True                                                  | Validation, exam                            |
| Photos of Wikimedia Commons of people under 18, with their age | True, from the year of birth or the title of the file | Training, validation, exam                  |

- **The unit is the person.** The part is a hash of the name, fixed before looking at a photo. Nobody of studies 2 and 7 is in validation or in the exam.
- About 25 people for validation and 100 for the exam. 60 of the exam have photos of 12 different years, over 25 years or more, for the second question of section 5.
- **Children**: only people who are adults today, born in 2007 or earlier. No medical photo. What exists is rare and often old.
- FairFace comes from Flickr (YFCC100M), under licenses that allow this use. Nobody asked the people in it. Its ages are opinions, so it never decides if a result is good.
- Datasets kept for research only (UTKFace, AgeDB, IMDB-WIKI) are not used here. If the open model is weak, a second model learned from one of them can tell how much the open photos cost. It would never be published nor used by the app, and its terms are read first.

## 4. What is learned

**An age is never one number.** The model gives how likely each age from 0 to 100 is. A photo of FairFace only says "between 20 and 29", and this is all that it teaches.

**From an age to a year.** The years are the year of birth plus the age. Training photos hold many young adults, and a family does not: this habit is divided out, so that only what the face says is left.

**One idea at a time**, on training, with people kept apart in 5 groups:

1. The print of the face alone.
2. The new reading of the face alone, close to the face or with the hair around it.
3. Both.
4. Windows: plus the words (baby, child, teenager, young adult, adult, old person), compared with the print of the photo.

Each one stays only if the mean log-likelihood of the true age gets better, with a 95 % interval above zero across people.

**Margin of error.** It is set for each range of age that is **estimated**, because the true one is unknown: child, teenager, young adult, adult, senior. On validation, a range where less than 75 % of the periods are right stays silent.

**Several people.** Each named person gives years, and they are multiplied. But one blurry photo misleads on everyone at once, so *n* people count as √*n*, not as *n*. People of the other photos of the event count less, because a group can be wrong.

**The same person again.** With dated photos, Verso can see that someone looks 5 years younger, and correct a part of it. The more photos, the larger the part. The dated photos also feed the clue that Verso already has, so both are measured together, never as if they were independent.

## 5. The decision

Validation chooses, then everything is frozen and its hash written down. The exam is opened once. Intervals are at 95 %, over people drawn at random 10,000 times. Mac and Windows are decided apart.

| Case                                | It is kept when, on the exam                                                                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No dated photo of the person        | 80 % or more of the periods hold the true year, their median length is 25 years or less, and at least half of the photos get one                                                          |
| Up to 10 dated photos of the person | The median period is at least 3 years shorter than today, the interval of the mean difference is below zero, and the share of right periods and of photos with an answer are not lower |

- The words, the group and the correction for one person stay only if each one brings a clear gain by itself.
- **Children are reported apart.** With fewer than 30 children in the exam, their result is "not proved", whatever it is.
- Also shown: each range of age, color and black and white, before and after 1980.

**Stop early.** The first trial uses only the 87 people, already on the disk. If the median error is above 10 years for each system, the study stops there.

## 6. After the exam

A private trial on the family photos of the person who asked for Verso, on their computer only, if they agree at that moment. It tells if children who grow up and groups of several people work. It never serves to learn, and nothing about it is published without their agreement.

## 7. What this study cannot say

- Public figures are photographed at their best, and are mostly adults. They are not a family.
- One family cannot prove a result, only show a fault.
- FairFace balances seven groups of people, as its authors named them. The exam does not, and no difference between groups is measured.
- Groups of named people with known births are rare on Wikimedia Commons. The gain of several people is mostly computed from separate photos, which is too optimistic.

## 8. Privacy

Photos are downloaded one at a time from Wikimedia Commons, and deleted at the end with FairFace. No picture and no print of a face goes to the repository. Verso would store an age estimate on the computer of the person only, and only for people that they named.
