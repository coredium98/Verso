# Amendments

1. 2026-12-30, after a first look at 37 training photographers, exam closed. **The collections are too short for the question.** Half of them cover 6 years or less, so Verso 1.34.0 already gives a useful answer for 86 % of the photos, mostly from the folder. A box of family prints covers a life.

   - A second set of cases is added, **"a whole life"**: the days of each collection are spread from 1965 to 2010, in the same order and with the same distances. Photos of one day stay on one day. The pictures do not change, so the look of an era is not simulated.
   - The rule is judged on "a whole life". On the true years, the new version must not lose: useful answers at most 1 point lower, wrong answers at most 1 point higher.
   - The rest of the rule does not change.

2. 2026-12-30, exam closed. **Settings chosen on training, and the freeze.**

   - Doubt of the group: 15 %. Between 5 and 15 % nothing changes; at 25 % the periods become longer. Tried on the 50 training photographers read at that moment, on a Mac only.
   - Snow: at least 70 % sure, 31 of 38 photos in the right months. Christmas: 7 of 7. Carved pumpkin: 2 of 2, one photographer. "Costume" is refused: 15 % of these photos are around Halloween. [Printed](results/signs-training.txt).
   - Training, a whole life, useful / wrong answers: 16.1 / 12.8 to 22.6 / 11.1 on a Mac, 11.2 / 23.4 to 11.7 / 22.8 on Windows. [Mac](results/training-mac.txt), [Windows](results/training-windows.txt).
   - Frozen: `dating.rs` a3e148a522addf33, `events.rs` 0beb5dbf7e1fddae, `season.rs` e5252dd86b11b18c, `measure.py` 050774e812013a60 (baaa05df0dde853c once its layout was formatted, still before the exam), `signs.py` 070fec6ffbd12656.

3. 2026-12-30. **The exam was opened, once.** 44 people, 3,033 photos.

   | A whole life, average of the four cases | Useful answers | Gain                | Wrong answers  | Difference          |
   | --------------------------------------- | -------------- | ------------------- | -------------- | ------------------- |
   | Mac                                     | 13.0 to 18.9 % | +5.9 (+5.0 to +6.9) | 11.8 to 9.4 %  | -2.4 (-4.5 to -0.8) |
   | Windows                                 | 8.3 to 8.9 %   | +0.6 (+0.3 to +1.0) | 20.3 to 19.3 % | -1.0 (-2.3 to -0.0) |

   **The rule is met on both systems.** On the true years: +1.0 on a Mac, nothing on Windows, and no more wrong answers. [Mac](results/exam-mac.txt), [Windows](results/exam-windows.txt).

   - All the gain comes from folders in order. By date with 30 % of the photos dated, a Mac goes from 16.7 to 32.5 % of useful answers. In a mixed folder, nothing changes: Verso proposes no group there on a Mac.
   - On Windows the gain is real but small, because its groups find few photos.
   - Most photos still get no short period: 81 of 100 on a Mac. Here nobody is named, so faces and lives do not help.

   **Signs.** [Printed](results/exam-signs.txt).

   - **Snow is not confirmed, so it is not in the app.** 11 of 11 photos are in the right months, but they come from 2 photographers, and the rule asked for 5. With training: 42 of 49, 19 photographers.
   - Christmas: 6 of 6, 3 photographers. Too few to confirm. It is shown because the object is the holiday itself, as the rule says. With training: 13 of 13, 7 photographers.
   - Carved pumpkin: none in the exam, 2 of 2 on training from one photographer. Shown for the same reason, and not confirmed.

   Snow was taken out of the code after the exam. Nothing else changed. These 44 people cannot serve again for the years.
