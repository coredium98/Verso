# 6. A year from the event, and clear signs of a season

**Question.** Does the group of an event give a shorter and still honest period to its photos?

**State on 2026-12-30.** Exam opened once, rule met on a Mac and on Windows. In the app since 1.35.0.

| Read                         | For                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| [The plan](PROTOCOL.md)      | The question and the rule, written before any computation                              |
| [The changes](AMENDMENTS.md) | What was decided later, what was frozen, the results of the exam                       |
| [`code/`](code)              | `event_cases.rs` asks the real core, `measure.py` counts, `signs.py` checks the season |
| [`results/`](results)        | Everything that was printed                                                            |

The photos are the ones of [study 3](../3-same-event/photos.csv). Each collection was read by the app itself, with [`MeasurePhotos.swift`](../shared/MeasurePhotos.swift), then by the shared code as Windows does.

**One thing is not explained.** In the trial with the real window, one run of 17 did not find the group of a photo a moment after having used it. It never happened again, and the grouping gave the same answer 3,000 times out of 3,000 when it was asked again and again.
