# 2. Year of a face (published in 1.33.0)

**Question.** A photo of someone lost its date. Verso knows 10 dated photos of this person. Which period does it give?

**Answer.** Longer periods, and right much more often. The results, the limits and what the trial in the app showed are in [`docs/measurements.md`](../../docs/measurements.md#the-year-of-a-face-1330).

| Test           |        | Photos with an answer | Periods that hold the true year | Usual length |
| -------------- | ------ | --------------------- | ------------------------------- | ------------ |
| Mac, 21 people | 1.32.1 | 50 %                  | 59 %                            | 14 years     |
|                | 1.33.0 | 81 %                  | 85 %                            | 34 years     |
| Windows, 6     | 1.32.1 | 49 %                  | 39 %                            | 11 years     |
|                | 1.33.0 | 84 %                  | 77 %                            | 30 years     |

Every condition is in [`results/test-run.txt`](results/test-run.txt). The test ran before one last correction: the released 1.33.0 also ignores a folder that mixes many years, a fault that the trial in the app showed. The face calculation did not change. The printouts of that correction were not kept, so its figures in the [deviations](DEVIATIONS.md) cannot be checked here.

## Who is on both sides

Nobody is in two parts. Inside a part, the same person has 10 photos with a date and one without, because this is what Verso meets: it knows someone, and a new photo has no date. Only the date of the tested photo is hidden.

## Files

[Protocol](PROTOCOL.md) · [Amendments](AMENDMENTS.md) · [Deviations](DEVIATIONS.md) · [Hashes of the frozen files](results/frozen.txt)

| Script                                                | What it does                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------- |
| `collect.py`, `fetch.py`                              | Find the people, download the photos                                |
| `analyze.sh`                                          | Read the photos with Verso itself                                   |
| `facelib.py`                                          | Keep the face of the person, build the libraries, score             |
| `model.py`, `baseline.py`, `validate.py`, `widths.py` | The candidates, and the choice on validation                        |
| `final_fit.py`                                        | The values that went into the core                                  |
| `family.py`, `selfcheck.py`, `cap.py`                 | A simulated family, to see a calculation that is too sure of itself |
| `core.py`, `dating_cases.rs`                          | The real core, 1.32.1 against the new one. The test ran with this.  |

`results/test-run-stopped.txt` is the first run on the test. It stopped on a mistake of the measuring script, told in the deviations.
