# Measurements

How the guesses of Verso were measured on real photos, and what came out. Read this before changing their settings.

The trials that are still going on, failures included, are in [`research/`](../research/README.md).

## Rules

- The photos are public, from Wikimedia Commons. They are deleted after the measure, and nothing about them is kept in Verso.
- The people are split in three parts before anything is looked at. **Training** gives the settings, **validation** chooses between them, and the **test** is opened once, after everything is frozen. A photographer or a person is in one part only.
- The rule that decides whether to publish is written before the test.
- A test that was opened cannot serve again to choose. The next model needs new people.
- The real code is measured, not a copy of it.

## Open models for Windows and the Mac

**Question.** Can models with an open license give Windows what it lacks, and could they replace those of Apple on a Mac?

**Data.** Two exams opened once: 40 new photographers (2,773 photos) for the events, and 60 new public figures (815 photos) for the faces.

| Events, photos in order | Links found | Wrong links |
| ----------------------- | ----------- | ----------- |
| Windows, 1.35.0         | 1.0 %       | 11.4 %      |
| Windows with SigLIP 2   | **22.3 %**  | 5.0 %       |
| Mac, 1.35.0             | 29.8 %      | 4.3 %       |

| Faces: pairs of one person found, with 1 wrong pair in 1,000 | All    | 20 years apart or more |
| ------------------------------------------------------------ | ------ | ---------------------- |
| Windows, 1.35.0                                              | 1.5 %  | 0.0 %                  |
| Windows with YuNet and AuraFace                              | 79.3 % | 48.4 %                 |
| Windows with YuNet and the 8-bit ArcFace                     | 88.0 % | 92.2 %                 |
| Mac, 1.35.0                                                  | 84.1 % | 81.2 %                 |

**What it says.** Windows gains a lot in both roles. YuNet and AuraFace are in the app since 1.36.0, SigLIP 2 since 1.37.0. A Mac keeps Apple Vision for the events, where SigLIP 2 finds 7.5 points fewer links, and ArcFace for the faces.

**Limits.**

- The file of ArcFace is under Apache 2.0, but the photos it learned from were for non-commercial research only. So Windows does not come with it. It is still in the Mac app, and will leave it: see [the architecture](architecture.md#open-models-on-windows).
- With 20 years between two photos, there are 64 pairs from 15 famous people. ArcFace may have seen them while it learned.
- Of 97 photos where SigLIP 2 saw snow, 95 were taken from November to April, or six months apart in the southern half of the world. They come from 11 people.
- Photos with several faces were left out, and nobody is under 18.
- Speed and memory were measured on a Mac only, not on a PC.
- The app was compared with the study on the faces of training: it finds as many pairs, with as many errors. On the events of training, it finds 25.3 % of the links with 5.1 % wrong, against 26.8 % and 4.9 % for the study with the same model: one shade of difference in a pixel already changes the numbers of the 8-bit file. These photos taught the model, so these figures only compare the two programs. The year of a photo without a date was not measured again with these faces.

The plan, the changes and everything printed are in [`research/7-open-models`](../research/7-open-models/PROTOCOL.md).

## The year of an event (1.35.0)

**Question.** Some photos of a box have a date. Does the event of a photo give it a shorter and still honest period?

**Rule.** Published on a system only if more photos get a useful answer, with a 95 % interval that excludes zero, and if the wrong answers do not grow by more than 1 point. A useful answer is a period of 10 years or less that holds the true year.

**Data.** 81 people for training, and an exam of 44 people opened once. These 44 had already served for the grouping of 1.34.0, but never for a year. Their photos cover few years, so the days of each person are spread from 1965 to 2010, in the same order. 10 % or 30 % of the photos have a date, by date or mixed.

| Exam, average of the four cases |        | Useful answers | Wrong answers |
| ------------------------------- | ------ | -------------- | ------------- |
| Mac                             | 1.34.0 | 13.0 %         | 11.8 %        |
|                                 | 1.35.0 | **18.9 %**     | 9.4 %         |
| Windows                         | 1.34.0 | 8.3 %          | 20.3 %        |
|                                 | 1.35.0 | **8.9 %**      | 19.3 %        |

The gain is +5.0 to +6.9 points on a Mac and +0.3 to +1.0 on Windows.

**Limits.**

- The years are spread by calculation, so the look of an era plays no part, and the photos are not scans of prints.
- Mixed folders gain nothing on a Mac, where Verso proposes no group for them.
- Nobody is named in these photos. The limits given by births and deaths are checked by tests of the code only.
- The signs of Christmas and Halloween are too rare here to be confirmed. Snow was refused by the rule: 11 photos of 11 are right, but from 2 people.

The plan, the changes and everything printed are in [`research/6-date-from-the-event`](../research/6-date-from-the-event/PROTOCOL.md).

## The year of a face (1.33.0)

**Question.** A photo of someone lost its date. Verso knows 10 dated photos of this person. Which period does it give?

**People.** 48 public figures photographed over at least 25 years, one photo for each year, from 1855 to 2026: 16 for training, 10 for validation, 22 for the test. Some photos had no face that could be found, so 15, 7 and 21 people were left on a Mac, and 8, 4 and 6 on Windows, where the model misses more faces.

**Rule.** Published only if the periods score better than those of 1.32.1 with a 95 % interval that excludes zero, and if at least 75 % of them hold the true year. The score is the length of the period, plus 10 for each year that it misses. No answer counts as the whole range of years.

| Test              |        | Photos with an answer | Periods that hold the true year | Usual length | Usual error of the best year |
| ----------------- | ------ | --------------------- | ------------------------------- | ------------ | ---------------------------- |
| Mac, 21 people    | 1.32.1 | 50 %                  | 59 %                            | 14 years     | 4 years                      |
|                   | 1.33.0 | 81 %                  | 85 %                            | 34 years     | 6 years                      |
| Windows, 6 people | 1.32.1 | 49 %                  | 39 %                            | 11 years     | 9 years                      |
|                   | 1.33.0 | 84 %                  | 77 %                            | 30 years     | 9 years                      |

The score is better by 26.6 on a Mac (18.0 to 35.0) and by 46.4 on Windows (27.3 to 68.3). When 5 % of the dates are wrong, 82 % of the periods are right on a Mac and 73 % on Windows.

**What was learned**

- 1.32.1 said 80 % and was right 59 % of the time. It had only been checked on a simulated family, whose faces follow the years better than real ones.
- An honest period is long. A face tells the time of life, not the year.
- On a Mac the faces help: with the same calculation and without looking at them, the score is worse for each person of training and validation. On Windows they add almost nothing.
- A calculation that is right with 10 photos can be too sure of itself with 150. The public figures have 24 photos at most and could not show it. The simulated family did, so each dated photo is trusted to about 4 years.

**Limits.** Few people, above all on Windows. Public figures, often photographed by professionals. One known person in each photo: groups were not measured. No scanned family prints.

**What the trial in the app showed.** The measure had put the photos outside any subfolder. In a folder that mixes many years, the folder counted as a proof: on validation, 65 % of the periods were right instead of 86 % (44 % with 1.32.1). A folder now counts only when three quarters of its dates are within 5 years of the middle one. The people of the test were measured again to check the final code, not to choose: the results of the table hold, in a mixed folder or not. In a mixed folder, 1.32.1 was right 49 % of the time on a Mac and 35 % on Windows.

**Measured again on new people (1.37.0).** The exam of [study 8](../research/8-age-of-a-face/README.md) used the same calculation, with 10 dated photos and the year of birth. The periods of adults were right for 83 % on a Mac (49 people) and 74 % on Windows (55 people), with a usual length of 31 years. Windows is just under the 75 % that this rule asked for.

**And once more, with other settings (1.37.1).** [Study 9](../research/9-honest-periods/README.md) took 60 other people, photographed during 25 years or more. 1.37.0 was right for 85 % on a Mac (47 people) and 79 % on Windows (48 people). New settings were right for 87 % and 91 %, but answered less often, and their score was not proved better. The rule was written before, so Verso keeps the settings of 1.37.0.

**A mistake of the measure.** The first run on the test counted one group of four people twice and left another one out, then stopped before Windows. The script was fixed and run again with the same frozen code. The first result on a Mac was almost the same: 86 % of the periods right, and a score better by 25.8.

## A learned model for the same event (1.34.0, on a Mac)

**Question.** The same as below, with other people, and for folders that kept their order. The plan, the trials and the exam are in [study 5](../research/5-same-event-paper/AMENDMENTS.md).

**People.** 81 photographers to learn and to choose, 44 others for the exam (3,033 photos), opened once.

**Rule.** At most 10 % of wrong links, more links found than 1.33.0 when the photos are in order, and not more wrong links when they are mixed.

| Exam, 44 people                | Mixed: found / wrong | Mostly in order | In order     |
| ------------------------------ | -------------------- | --------------- | ------------ |
| 1.33.0                         | 5.8 / 4.7 %          | 14.5 / 4.9 %    | 20.3 / 9.3 % |
| The model, in the study        | silent               | 12.8 / 3.9 %    | 34.7 / 9.6 % |
| The model, in the app (1.34.0) | silent               | 12.5 / 3.9 %    | 34.2 / 9.2 % |

The last line was measured after the exam, to check the code and not to choose. The app differs a little because it takes the copies away first, and because it follows the color profile of each file.

**What it does not do.**

- 9.6 % is just under the limit: the interval goes from 4.2 to 15.6 %. Other people could be above.
- **A folder that holds a single event is often silent too**, because all its photos look alike and no neighbor stands out. This is why the interface names both reasons.
- These are public photos, not scans of family prints.
- A folder of more than 300 photos is read in several parts. The study had about 65 photos for each person.

**Time.** 32 ms more for each photo at the analysis, and half a second to group 1,500 photos.

## A learned model for the same event (refused)

**Question.** Which photos of a folder come from the same moment, when each photographer has a collection of real events and single photos?

**People.** 40 photographers: 15 for training, 7 for validation, 18 for the test. No almost identical photos were found across the parts.

**Rule.** On a Mac, more links found than 1.32.0 in mixed collections, and at most 10 % of wrong links.

| Test on a Mac      | Links found, mixed | Wrong links, mixed | Links found, in order | Wrong links, in order |
| ------------------ | ------------------ | ------------------ | --------------------- | --------------------- |
| 1.32.0, still used | 4 %                | 20 %               | 13 %                  | 10 %                  |
| Learned model      | 15 %               | 49 %               | 38 %                  | 31 %                  |

It finds more and makes too many mistakes, so it was not published. On validation it had only 5 % of wrong links in mixed collections. Two photographers of the test make three quarters of the mistakes. One of them takes planes at the same airport on many days: the same place and the same subject are not the same day. Without these two, 26 % of the links would still be wrong. On Windows the model finds almost nothing in mixed collections.

**For the next try.** New photographers, more of them in validation, and some who go back to the same places.
