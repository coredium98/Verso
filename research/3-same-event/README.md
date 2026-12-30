# 3. Same event, again

**Question.** Which photos of a folder come from the same moment, without any date?

**What the model is asked.** One thing only: "do these two photos come from the same moment, yes or no?" It answers with a probability for each pair, then the pairs are put together in groups.

**Hypothesis.** Without any date, a model trained on other people finds more photos of the same event than Verso does today, with at most 10 % of wrong links. The [rule](#rule-to-publish) says when it is confirmed. If it is not, that is published too.

**State on 2026-12-29: stopped on training.** Everything below was measured on training, with cross-validation by photographer. This study never analyzed validation and test, and nothing here is in the app. They were opened once on 2026-12-30, as the exam of study 5. The work starts again in [study 5](../5-same-event-paper/PROTOCOL.md), with one plan written first. That plan also says which results below cannot be trusted yet, and why. The first study, refused on its test, is in [study 1](../1-same-event-refused/README.md).

## People

| Part                              | Photographers        | Use        |
| --------------------------------- | -------------------- | ---------- |
| Photographers of the first study  | 40                   | Training   |
| New                               | 19                   | Training   |
| New, who mostly photograph people | 12 used, more coming | Training   |
| New                               | 12                   | Validation |
| New                               | 32                   | Test       |

Up to half of the events of the new photographers are returns to the same place on another day, because the first model failed on them.

## Words

- **Event**: photos of one author with less than 3 hours between two of them.
- **Link**: two photos of the same event. **Links found**: the share of the true links that the groups contain. **Wrong links**: the share of the links proposed that are false.
- **Pairs**: the average precision on pairs of photos, one value for each photographer, then the mean. A model that answers at random gets 0.069.
- **Mixed**: the photos are shuffled. **Mostly in order**: whole events are moved around, then one photo out of five is put somewhere else at random. **By date**: the photos follow their true date. The model sees the place in the folder, never the date.
- **In order**, in the first trials: the photos of an event follow each other, but the events are not in their true sequence. This was too easy, so **by date** replaces it.

## Rule to publish

Decided before validation and test were opened. The three conditions are needed on the test:

1. at most 10 % of wrong links when the photos are mixed, mostly in order, and by date;
2. clearly more links than the app of today by date: the whole 95 % interval of the gain is above zero;
3. when they are mixed, not more wrong links than the app of today, and no clear loss of links.

On validation, the threshold must keep at most 8 % of wrong links, as the protocol says, to leave a margin. The interval of the wrong links is reported but does not decide: with 32 photographers it will be wide.

The first rule asked for clearly more links in mixed collections. It was changed after training showed that the gain is in the order of the photos, and before any validation. This makes the hypothesis easier to confirm, so the mixed result must always be shown next to the others.

## Where it stands

71 training photographers. Each one is scored by a model that never saw them. One threshold serves for every order, and it is chosen without the photographers it is applied to.

| Order of the photos | App of today: found / wrong | New model: found / wrong | Interval of the wrong links | Links gained, in points |
| ------------------- | --------------------------- | ------------------------ | --------------------------- | ----------------------- |
| Mixed               | 4.3 % / 19.6 %              | 3.8 % / 9.9 %            | 3.0 to 17.4 %               | -2.0 to +1.2            |
| Mostly in order     | 9.6 % / 10.6 %              | 13.3 % / 5.4 %           | 2.3 to 9.5 %                | +1.0 to +6.8            |
| By date             | 14.3 % / 12.8 %             | 30.1 % / 10.1 %          | 6.5 to 14.4 %               | +11.8 to +20.1          |

- By date, it finds twice as many links. In a mixed folder it finds no more, but it is wrong half as often.
- **It is right at the limit of 10 %.** By date, 25 of the 67 photographers who get a group have more than 10 % of wrong links.
- An earlier version of this page said 42 % of the links in order. That came from an order that was too easy, and from a separate threshold for each order.

## What helps

Each part of the model of today is removed in turn. This is what the pairs lose, on 71 photographers.

| Part                                                         | Mixed  | By date | By date, some photos in gray |
| ------------------------------------------------------------ | ------ | ------- | ---------------------------- |
| Colors                                                       | -0.018 | -0.007  | -0.001, not clear            |
| Small details of the place                                   | -0.011 | -0.001  | -0.005                       |
| Learned projection: what changes inside an event counts less | -0.008 | -0.004  | -0.005                       |
| Products of two clues                                        | -0.003 | -0.025  | -0.028                       |
| Black and white: training with gray copies, and a clue       | 0.000  | +0.001  | -0.034, not to be trusted    |
| Place in the folder                                          | -0.001 | -0.254  | -0.273                       |

Almost all of the gain by date comes from the place in the folder. In a folder with no order, only the picture is left.

Other trials that helped, and are not in the model yet:

| Trial                                                | Pairs, mixed              | Pairs, old order        |
| ---------------------------------------------------- | ------------------------- | ----------------------- |
| Leaning on the photos already identified, 30 % known | +0.009 (0.006 to 0.013)   | +0.019 (0.015 to 0.022) |
| Pulled a little by the answers of a person           | +0.001 (0.000 to 0.002)   | +0.014 (0.010 to 0.019) |
| Pulled more                                          | 0.000 (-0.005 to 0.005)   | +0.032 (0.018 to 0.048) |
| Pulled hard                                          | -0.025 (-0.038 to -0.013) | +0.019 (0.001 to 0.039) |
| More photos for each person: a quarter, half, all    |                           | 0.763, 0.798, 0.814     |

In the last trial only the training collections were thinned. That also breaks the place in the folder, so part of the gain may not be real.

## What does not help

| Trial                                               | Result                                                                                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Faces                                               | Worse on the 12 photographers of people: pairs -0.024 mixed, -0.010 in the old order                                                                     |
| Clothes, number and size of people, face of one age | No gain, also on photographers of people                                                                                                                 |
| Place and person together                           | No gain                                                                                                                                                  |
| DINOv2, a stronger picture model (88 MB)            | Left out for its size. Better on pairs (0.456 against 0.431 alone, and 0.012 lost without it). No gain was seen on groups, but no interval was computed. |
| Stacking: one model for each question, then a judge | Same as one model (0.480 against 0.477, 71 photographers). A plain average is worse: 0.467.                                                              |
| More weight on hard examples                        | Pairs -0.004, no clear gain on groups                                                                                                                    |
| Same object, by matching small parts                | Pairs +0.003 (-0.001 to 0.007), not kept                                                                                                                 |
| Rank, unusual likeness, subject against place       | No clear gain                                                                                                                                            |
| Products of three clues                             | Nothing clear on groups                                                                                                                                  |
| Decision trees with every interaction               | In order, pairs +0.017 but nothing more on groups. Mixed, pairs -0.008.                                                                                  |
| Strong adjustment to the answers of a person        | Pairs -0.025 mixed                                                                                                                                       |
| More photographers of the same kind                 | Flat from 10 for the small model. A model with more clues was still improving at 18, so this has to be done again.                                       |
| More photographers of people: 0, 6, 11              | Pairs +0.004 mixed, not clear in order                                                                                                                   |

## What the mistakes say

The 15 worst ones, looked at by eye on the 40 photographers of the first study, are of two kinds: the same place on another day, and the same kind of thing somewhere else (two planes, two cranes). For the first kind, a person would often be wrong too.

The same people come back at most events of a family. This may be why a face says who is there and not which event it is.

## Black and white

One event can hold both color and black-and-white photos, so black and white is neither a date nor another event. In each collection, about 28 % of the photos were turned to gray, by whole events and one by one, half of them with a brown tint.

| By date, with gray photos            | Pairs | Links found / wrong |
| ------------------------------------ | ----- | ------------------- |
| Without the part for black and white | 0.689 | 24.8 % / 8.8 %      |
| With it                              | 0.723 | 28.6 % / 9.8 %      |

**Do not trust this gain (found on 2026-12-30).** Whole events were turned to gray by the computer. So being both gray is twice as common for two photos of one event: 15.8 % of these pairs, against 7.4 % of the others. The model knows when both are gray, and could learn this trick. How much of the gain comes from it is not known. The scores on photos in color do not use these copies, but the model learned from them. [Study 5](../5-same-event-paper/REVIEW.md) turns each photo on its own.

Verso sees by itself which photos are gray: all the 1,323 that were turned, and 151 others that have almost no color. In the first trial the model was told, which was too easy. Photos in color lose nothing.

A photo turned to gray by a computer is not a print from black-and-white film. This has to be checked on real ones.

## Was there a leak?

A leak is when the model gets a piece of the answer that it will not have in real life. Every script was read again on 2026-12-29, following the eight types of [Kapoor and Narayanan](https://doi.org/10.1016/j.patter.2023.100804), then three checks were run ([`audit.py`](code/audit.py), [printed](results/audit.txt)).

| Check                                                    | Expected               | Found                                                         |
| -------------------------------------------------------- | ---------------------- | ------------------------------------------------------------- |
| The answers are shuffled, everything runs again, 5 times | Chance, 0.069          | 0.071 to 0.074. With the true answers: 0.475 to 0.726.        |
| The scored photographer is also put in training          | Better, this is a leak | +0.03. This is what remembering somebody would be worth here. |
| Almost identical photos of two training photographers    | None                   | 3 pairs above the limit. Looked at: different photos.         |

| Type of leak                              | Here                                                                                                                                                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No test set                               | Not in this study. Opened once, in study 5.                                                                                                                                                                          |
| Preparation computed on training and test | No. Scales and projection are fitted without the scored photographers. What makes a photo unusual in its own collection uses that collection, without any answer: the app has the whole folder too.                  |
| Clues chosen on training and test         | Partly, inside training. Clues and settings were chosen on the photographers they are reported on. Choosing them again without one fifth gives the same score (0.477), but only the test will settle it.             |
| Duplicates                                | No, see above. No author and no title is in two parts. The pictures of validation and test will be compared at the freeze.                                                                                           |
| A clue that gives the answer away         | **Found three times.** The model was told which photos are gray, and the old order put each event together: both corrected. The gray copies follow the events: found after this study stopped, corrected in study 5. |
| Future used to predict the past           | Does not apply.                                                                                                                                                                                                      |
| Training and test not independent         | **Found once, corrected.** See below.                                                                                                                                                                                |
| Test people unlike the real ones          | Yes. Public photographers are not a family. The final exam is for this.                                                                                                                                              |

### A mistake worth knowing

The first run on black and white said that the correction does harm: pairs in color fell by 0.03 to 0.04. One half of the photographers fits the projection, and the other half learns how much to trust it. The gray copy of a collection had often landed in the other half than its original. The projection already knew these events, looked better than it is, and got too much weight. With all the copies of a person in one half, the correction helps. The wrong version is kept in [`code/bw_leak.py`](code/bw_leak.py). The trials without copies do not have this problem.

## Limits

- Public photos show places and things more than people. Verso reads a face on 7 % and 11 % of the photos of the first two groups, and on 44 % for the photographers of people.
- Collections have about 65 photos. A real one has hundreds or thousands, with more chances to be wrong.
- No scanned prints.
- The way to choose the threshold is fragile. With five other ways to split the photographers, four give the same groups, and one gives a threshold so high that almost nothing is found.
- Windows was not measured in this study.

## Open question

Adding the picture and the shape of the photo (its length and width) together to DINOv2, colors and details gives +0.005 on pairs (0.002 to 0.009). The rule asks for 0.005 for each clue, so this pair of clues does not pass. The shape may only tell which camera was used, which would not help with scanned prints.

## Still to try

The first two are in the plan of study 5.

- A steadier way to choose the threshold, before validation.
- Larger collections, with up to 16 events for each person.
- The same people in the same year.

## Related work

| Work                                                                                                                          | What it does                                                               | What is different here                    | Read        |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------- | ----------- |
| [Becker, Naaman, Gravano, WSDM 2010](https://doi.org/10.1145/1718487.1718524)                                                 | Learns how to compare two documents, then groups photos of Flickr by event | It has titles, tags and times             | In full     |
| [Petkos, Papadopoulos, Kompatsiaris, ICMR 2012](https://doi.org/10.1145/2324796.2324825)                                      | Uses events that are already known to learn how to group new photos        | It has the data that goes with the photos | In full     |
| [Cooper, Foote, Girgensohn, Wilcox, ACM TOMM 2005](https://doi.org/10.1145/1083314.1083317)                                   | Groups a personal collection by time, or by time and picture               | It has times                              | In full     |
| [Witsenboer, master's thesis, Radboud 2021](https://cs.ru.nl/masters-theses/2021/M_Witsenboer___Image_based_time_synergy.pdf) | Groups photos by what they show, without times, when their order is known  | Mixed photos are left for later           | Parts of it |
| [Kapoor, Narayanan, Patterns 2023](https://doi.org/10.1016/j.patter.2023.100804)                                              | Eight types of leak, found in 17 fields                                    | Used as the list of checks above          | Parts of it |

What was learned from each one is in [the papers](../papers/README.md).

## Files

[Protocol](PROTOCOL.md) · [Amendments](AMENDMENTS.md) · [Deviations](DEVIATIONS.md) · [Model](MODEL.md) · [Photos](../DATA.md) · [Every trial](../experiments.csv) · [What the scripts printed](results)

| Script                                                              | What it does                                                            |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `collect.py`, `collect_people.py`, `collect_people2.py`, `fetch.py` | Find the photographers, download the photos                             |
| `extract.swift`, `appread.sh`, `dinoread.py`                        | Read the photos: Apple Vision, Verso itself (faces and clothes), DINOv2 |
| `pairs.py`                                                          | The clues between two photos. Everything starts here.                   |
| `alone.py`, `first.py`, `faces_first.py`, `share.py`                | First look at each clue                                                 |
| `forward.py`                                                        | One clue at a time                                                      |
| `stack.py`                                                          | One model for each question, then a judge                               |
| `groups.py`, `groups59.py`                                          | From pairs to groups, hard examples, trees, learning curve              |
| `errors.py`, `ideas.py`, `patches.py`                               | The worst mistakes, and the clues they suggested                        |
| `learned.py`                                                        | The learned projection                                                  |
| `against.py`, `size.py`                                             | Against the app of today, with and without DINOv2                       |
| `yours.py`, `inter.py`                                              | Products of clues, and what a person's answers bring                    |
| `folks.py`, `more.py`                                               | Photographers of people: faces, clothes, more people, more photos       |
| `bw.py`, `bw_leak.py`                                               | Black and white, first trials                                           |
| `check.py`, `audit.py`                                              | **The current model**, each part removed, and the checks for a leak     |

## Repeat it

After the [setup](../README.md#repeat-it), from the root of the repository:

```bash
C="$PWD/research/3-same-event/code"
cd "$VERSO_STUDY/study2"
python3 "$C/fetch.py"                         # the photos of training, several hours
"$C/appread.sh" dev                           # faces and clothes, with Verso itself
"$C/appread.sh" train
"$C/appread.sh" people
python3 "$C/dinoread.py" dev train people     # DINOv2, still asked for by the loader
python3 "$C/groups59.py"                      # writes g59.pkl, which most trials read
python3 "$C/folks.py"                         # writes g71.pkl
python3 "$C/check.py" app                     # the app of 1.32.0, for the comparison
python3 "$C/check.py"                         # the current model
python3 "$C/audit.py"                         # the checks for a leak
```

- DINOv2 is the file `onnx/model.onnx` of [onnx-community/dinov2-small](https://huggingface.co/onnx-community/dinov2-small), saved as `study2/dino/model.onnx`. Its SHA-256 starts with `f22797eabf810a75`.
- `check.py app` and `against.py` need the core of 1.32.0: `git worktree add "$VERSO_STUDY/cores/new" v1.32.0`.
- `learned.py` needs `python3 "$C/patches.py" dev 0 1`, then the same with `train`.
- `photos.csv` lists more photographers of people than the 12 of these results, which are numbers 00 to 11. `folks.py` takes all those that are downloaded.
- The places of the photos are not in `photos.csv`. They only served to count the returns to one place, so `groups59.py` cannot repeat the trial on hard examples in the same way.
- `season.py` and `errors.py` need the names of the scenes in `study2/seen/classes.txt`.
