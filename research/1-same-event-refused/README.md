# 1. Same event, first model (refused)

**Question.** Which photos of a folder come from the same moment, when each photographer has a collection of real events and single photos?

**Answer.** The learned model finds more, and makes too many mistakes. It was not published.

| Test on a Mac, 18 people | Links found, mixed | Wrong links, mixed | Links found, in order | Wrong links, in order |
| ------------------------ | ------------------ | ------------------ | --------------------- | --------------------- |
| 1.32.0, still used       | 4.0 %              | 20.1 %             | 12.8 %                | 9.9 %                 |
| Learned model            | 14.7 %             | 48.9 %             | 38.0 %                | 30.7 %                |

The rule asked for at most 10 % of wrong links in mixed collections. Every condition, with its intervals, is in [`results/test-run.txt`](results/test-run.txt).

## What was learned

- **Seven people are too few for a validation.** The model had 5 % of wrong links there, and 49 % on the test. The 5 % was noted during the study, and its printout was not kept.
- Two photographers of the test make three quarters of the mistakes. One takes planes at the same airport on many days. Without them, 26 % of the links would still be wrong (computed by hand after the test).
- The same place and the same subject are not the same day. Study 3 looks for photographers who go back to a place.
- Some projections were fitted on all of training, so their cross-validation leaked: 0.72 inside training, 0.44 on new people (noted during the study). They were not chosen. Study 3 fits them inside each fold.

## Files

[Protocol](PROTOCOL.md) · [Amendments](AMENDMENTS.md) · [Deviations](DEVIATIONS.md) · [Hashes of the frozen files](results/frozen.txt)

| Script                                              | What it does                                                     |
| --------------------------------------------------- | ---------------------------------------------------------------- |
| `collect.py`, `fetch.py`                            | Find the photographers, download the photos                      |
| `analyze.sh`, `restudy.rs`                          | Read the photos with Verso itself, Mac then Windows              |
| `lib.py`, `feats.py`                                | Load, make the conditions, compare two photos, score             |
| `train.py`, `cv.py`, `select_model.py`, `choose.py` | Fit, and choose on validation                                    |
| `ablate.py`, `variants.py`, `explore.py`            | What each clue is worth, on training                             |
| `leak.py`                                           | No almost identical photo in two parts                           |
| `core.py`, `cases.rs`, `parity.py`                  | Run a real version of the core, and check that it gives the same |
| `final.py`, `dated.py`, `aged.py`                   | The test, once                                                   |

The scripts compare versions of the core kept in `$VERSO_STUDY/cores/<name>`: `old` is 1.31.0, `new` is 1.32.0, `dev` is the refused model. The refused model is not in the repository, so the test cannot be run again from here. The scripts are here to be read. Some trials also used the photographers of an earlier measure, whose list was not kept in this form.
