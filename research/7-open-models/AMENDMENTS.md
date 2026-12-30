# Decisions made after the plan

1. 2026-12-30. No new photo read. **Results of the events on training**, 81 people. [Everything printed](results/events-training.txt).

   | By date: found / wrong          | At the 7 % limit | Against Vision      |
   | ------------------------------- | ---------------- | ------------------- |
   | Windows today                   | 2.7 / 20.8       |                     |
   | Vision (Mac today)              | 33.8 / 6.5       |                     |
   | SigLIP 2, 8-bit                 | 29.9 / 6.9       | -3.9 (-5.3 to -2.5) |
   | SigLIP 2, 16-bit                | 29.6 / 6.9       | -4.2 (-5.7 to -2.7) |
   | **SigLIP 2, 8-bit, as on a PC** | 29.6 / 6.6       | -4.2 (-5.7 to -2.8) |
   | Vision and SigLIP 2 together    | 33.0 / 6.3       | -0.8 (-1.7 to +0.2) |
   - **The 8-bit file is taken**: it does as well as the one twice as large.
   - **The two together: refused.** Nothing is gained. It is not tried on the exam.
   - "As on a PC" uses the colors of the whole photo, because Windows has no outline of the people. It costs nothing clear.
   - The chance to pass on Windows is 77, 86 and 92 in 100 with limits of 8, 7 and 6 %. As in study 5, the best one is taken: **6 %, threshold 0.92**, 25.8 % found. It is above 80, so the exam is opened for Windows. In the file, the "chance" of the lines without "PC" compares with the Mac of today and is not used.

2. 2026-12-30. No new photo read. **Signs, on training.** [Everything printed](results/signs-training.txt). The first words were too wide: "children in Halloween costumes" found any colorful child, and "Santa Claus" anything red. They were removed after looking at the mistakes. This is a choice made on training, and only the exam can confirm it.

   | Right / found  | SigLIP 2, fixed words | Vision  |
   | -------------- | --------------------- | ------- |
   | Christmas      | 7 / 7                 | 8 / 8   |
   | Carved pumpkin | 4 / 4                 | 2 / 2   |
   | Snow           | 29 / 30               | 35 / 38 |
   - **Snow now means November to April**, not December to March. Most of what the first rule called mistakes was one snowy day, 30 November. This is a new hypothesis, written before the exam.
   - These six months hold 45 % of all the photos. So 90 % right says less than it seems.
   - **The season without a sign: refused.** Winter is right for 73 %, spring for 62 %. Not tried on the exam.
   - The pumpkins are four photos of one person. The limit is 0: closer to a pumpkin than to any ordinary thing.

3. 2026-12-30. No photo read. **Babies and children** will be judged by looking at the photos that are found, not with new photos of children taken from categories. It avoids gathering such photos.

4. 2026-12-30. **The candidate for events is frozen**: [fingerprints](results/events-frozen.txt). On 19 people of training that it never saw, it finds 19.2 % of the links by date with 5.7 % wrong ([rehearsal](results/events-rehearsal.txt)). This is what to expect from the exam. In that rehearsal the Mac is flattered: its model learned from these 19.
