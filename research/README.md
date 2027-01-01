# Research

How Verso learned to recognize an event and a year: the questions, the methods, the trials and the failures. Someone who never saw this work should be able to check it, repeat it, and disagree with it.

| Study                                                         | Question                                                                                         | State on 2026-12-31                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [1. Same event](1-same-event-refused/README.md)               | Which photos come from the same moment?                                                          | Test opened. **Refused**: too many wrong links.                                                                                                                                                                                                                                      |
| [2. Year of a face](2-year-of-a-face/README.md)               | Which period does a photo without a date come from?                                              | Test opened. **Published** in 1.33.0.                                                                                                                                                                                                                                                |
| [3. Same event, again](3-same-event/README.md)                | Same as 1, with new people and one clue at a time.                                               | **Stopped on training.** Its validation and test served as the exam of study 5.                                                                                                                                                                                                      |
| [4. Season](4-season/README.md)                               | Does the picture tell the time of year?                                                          | First look, on training only.                                                                                                                                                                                                                                                        |
| [5. Same event, the paper](5-same-event-paper/PROTOCOL.md)    | Same as 3, with one plan written first and a hypothesis to confirm or refuse.                    | The paper is paused. A shorter plan replaces it, for real family prints. **Exam opened, rule met**, in the app since 1.34.0 (Mac): [results](5-same-event-paper/AMENDMENTS.md).                                                                                                      |
| [6. A year from the event](6-date-from-the-event/PROTOCOL.md) | Does the group of an event give a year to its photos? Which signs of a season are clear?         | **Exam opened, rule met**, in the app since 1.35.0: [results](6-date-from-the-event/AMENDMENTS.md). Snow refused.                                                                                                                                                                    |
| [7. Open models](7-open-models/PROTOCOL.md)                   | Can models with an open license replace those of Apple on a Mac, and give Windows what it lacks? | **Exams opened.** Windows gains a lot from SigLIP 2 (events, snow) and from YuNet with ArcFace or AuraFace (faces). A Mac keeps Apple Vision and ArcFace. YuNet and AuraFace are in the app for Windows since 1.36.0, SigLIP 2 since 1.37.0: [results](7-open-models/AMENDMENTS.md). |
| [8. Age of a face](8-age-of-a-face/README.md)                 | Does the age that a face shows make a period shorter, without more mistakes?                     | **Exam opened, rule not met**: shorter periods, but right a little less often. Not in the app.                                                                                                                                                                                       |
| [9. Honest periods](9-honest-periods/README.md)               | Can other settings make the periods right as often as they say?                                  | **Exam opened, rule not met**: right more often on Windows, but silent more often, and not proved better. The app keeps its settings.                                                                                                                                                |
| [11. Describing a photo](11-photo-descriptions/README.md)     | Can a model on the computer write a caption in French, with what Verso already knows?            | First look on 2027-01-01, on 24 public photos. Nothing in the app.                                                                                                                                                                                                                   |

**What the models are asked.** Studies 1, 3 and 5: "do these two photos come from the same moment, yes or no?" Study 2: "between which years was this photo of someone taken?" Nothing else. No model names a person, a place or an event.

Results that were confirmed on a test are also in [`docs/measurements.md`](../docs/measurements.md), for the people who change the code.

## If you review this work

Read in this order: this page, the [plan of study 5](5-same-event-paper/PROTOCOL.md), the `README.md` of study 3, its [protocol](3-same-event/PROTOCOL.md) and [amendments](3-same-event/AMENDMENTS.md), its [deviations](3-same-event/DEVIATIONS.md), then [the trials](experiments.csv).

A first outside review, on 2026-12-29, made 25 remarks. Two were serious: the photos "in order" were in an order that was too easy, and the model was told which photos were gray. Both were measured again, and the figures went down.

A second one, on 2026-12-30, read the plan of study 5. It found one more leak, in the black-and-white copies of study 3. [What it said and what was done](5-same-event-paper/REVIEW.md).

**The photos marked `validation` and `test` in study 3 were the exam of studies 5 and 6, opened on 2026-12-30.** They cannot serve as an exam again. The 40 photographers and the 60 people of the exam of study 7 were opened the same day, and the 100 people of the exam of study 8 and the 60 of study 9 on 2026-12-31. The next one needs new people.

Weak points that we know about, and where another opinion helps the most:

1. The clues and settings of study 3 were chosen on the people they are reported on. Only the test will tell how much this flatters the figures.
2. Many trials used the same 59 photographers. Some of the small gains may be luck.
3. Public photographers are not a family. They show fewer people and more places.
4. A collection here has about 65 photos. A real one has thousands, and more chances to be wrong.
5. Aged and black-and-white photos are simulated. In study 3, the black-and-white ones also gave a part of the answer away.
6. The interval on a gain covers the choice of the photographers, not the choice of the model.
7. The code was written to answer questions fast. It was formatted for reading, and its paths were made general. Nothing else changed, but the hashes in `frozen.txt` are those of the files before this. The protocols as they were frozen are kept in `results/*-as-frozen.txt`.

## What each folder holds

| File            | What it is                                                         |
| --------------- | ------------------------------------------------------------------ |
| `README.md`     | The question, the results, what was learned, the limits            |
| `PROTOCOL.md`   | Written before any photo was gathered. Only its layout changed.    |
| `AMENDMENTS.md` | Every later decision, in order, with what was known at that moment |
| `DEVIATIONS.md` | What did not go as written                                         |
| `photos.csv`    | The photos and the part each one belongs to                        |
| `code/`         | The scripts                                                        |
| `results/`      | What the scripts printed                                           |

[experiments.csv](experiments.csv) has one line for each main trial of all the studies: who had the idea, what it was compared with, the result, its interval, the decision and the script. [DATA.md](DATA.md) describes the photos of all the studies. [MODEL.md](3-same-event/MODEL.md) describes the model of study 3.

## Method

1. **Write the protocol first**: the question, the people, the measure, and the rule that decides whether to publish.
2. **Split by person** before looking at anything: training, validation, test.
3. **Change one thing at a time.** A clue stays only when the whole gets better, with a 95 % interval of the gain above zero across people. Then try to remove the older ones.
4. **Fit everything inside each fold**, projections too.
5. **Look at the worst mistakes** before inventing a new clue.
6. **Choose the simpler model** when two are equal, and the one that can be explained.
7. **Validation chooses, then everything is frozen.** The test is opened once.
8. **Look for leaks** with shuffled answers before believing a result.
9. **Try it in the real app** before publishing.
10. **Write failures down** like the rest.

### Who may be on both sides

There are two questions, and each has its own rule.

| What is tested                                                    | Same person on both sides? | Why                                                                         |
| ----------------------------------------------------------------- | -------------------------- | --------------------------------------------------------------------------- |
| The general model, shipped with the app                           | No                         | It arrives in a family it never saw                                         |
| What Verso learns from the photos a person has already identified | Yes, with other photos     | It really has these answers. Only the answer of the tested photo is hidden. |

For example, Marie is in training with her whole collection, and Luc is in the test with his. The model never saw Luc: it compares his photos with each other. If Luc were in training too, it could succeed because it remembers his living room. To test what Verso learns from a person, a few photos of Luc are identified during the test, and only the others are scored.

In studies 1 and 3, a person is a **photographer with a whole collection**, not somebody in a photo. All the copies of a collection, for example in black and white, stay on the side of the original. Study 3 broke this rule once, and [the result looked reversed](3-same-event/README.md#a-mistake-worth-knowing).

### What the model learns from

In studies 1 and 3 the answer is yes or no, so the error is the logistic loss: being sure and wrong costs much more than being unsure and wrong. It is computed on the pairs of photos of the training people only. On validation and on the test, the model answers and nothing is adjusted any more.

## What a suggestion must do

These come from the person who asked for Verso, and they weigh on the choice of a model.

- Say which clues decided, and how much each one counted.
- Offer several choices when it is not clear.
- Give only what is known. A year alone is a good answer: "possibly a Christmas, between 1984 and 1990".
- Never invent a place, a date or a name.
- Learn from the photos that a person identified, on their computer only.

## Planned

1. A last exam on one private collection of scanned prints, on its owner's computer. It never serves to train or to choose.
2. A shorter period for a photo without a date. The event group is in the app since 1.35.0. The age that a face shows failed its exam in study 8. All the clues together, on real family photos, would be a study of its own.
3. A season or a holiday, only when a clear sign is seen.
4. Later: things of a period (cars, clothes, televisions), and a calendar that can be read in the picture.

## Repeat it

You need a Mac with Apple silicon and Xcode, because the picture prints come from Apple Vision. Another version of macOS may give other prints. These results come from macOS 27.2, Python 3.13.9 and Swift 6.4.4.

```bash
pip install -r research/requirements.txt
export VERSO_STUDY="$HOME/verso-study"       # photos and results, outside the repository
export PYTHONPATH="$PWD/research/shared:$PWD/research/1-same-event-refused/code"
mkdir -p "$VERSO_STUDY/study2/seen" "$VERSO_STUDY/study2/dino"
python3 research/shared/lists.py             # the lists of photos, from photos.csv
swiftc -O research/3-same-event/code/extract.swift -o "$VERSO_STUDY/extract"
```

Study 3 then gives its own commands. The scripts of studies 1 and 2 are here to be read: they need indexes and versions of the core that were not kept. The photos are downloaded one at a time, slowly, as Wikimedia Commons asks: count several hours. Scripts named `collect` show how the people were found. They need the list of people already used, which is not published, so start from `photos.csv`.

## Privacy

- The photos are public and free to use. The working copies are deleted at the end of a study.
- No face print, picture or index is in the repository.
- Photographers have a number instead of their name, and the position of the photos is left out. The page of each photo on Wikimedia Commons names its author, and some titles do too.
- Studies 2 and 8 name their people. They are public figures with their own category on Wikimedia Commons, and their birth year is public. Study 8 leaves out the photos of people under 18.
- Private photos are never described here: no names, folders, places or counts. Four notes of study 3 are shortened or left out for this reason.

## References

The papers behind study 5, and what each one changed, are in [papers](papers/README.md).

- [REFORMS](https://doi.org/10.1126/sciadv.adk3452), what to report in science that uses machine learning
- [Leakage and the reproducibility crisis](https://doi.org/10.1016/j.patter.2023.100804), the eight types of leak
- [ML Code Completeness Checklist](https://github.com/paperswithcode/releasing-research-code)
- [Cookiecutter Data Science](https://github.com/drivendataorg/cookiecutter-data-science), where things go in a project
- [Model Cards for Model Reporting](https://arxiv.org/abs/1810.03993) and [Datasheets for Datasets](https://arxiv.org/abs/1803.09010)
