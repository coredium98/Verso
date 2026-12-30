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

5. 2026-12-30. No new photo read. **Babies and children, on training**, judged by eye on the photos that are found.
   - "Baby" finds 13 photos and none is clearly a baby: young children, two monkeys, adults in white. **Refused.** These collections hold almost no babies, so this says little about a family.
   - "Child" finds 96 photos. The first 6 are children, from 4 people. Below a score of 0.043 it also finds crowds, empty playgrounds and small adults. **Refused**, because 6 photos are too few to choose a limit. Neither one is tried on the exam.

6. 2026-12-30. No new photo read. **Gathering, as it happened.** Commons and its image server both asked to slow down, because two searches and two downloads were running at the same time. Since then there is one search and one download at a time, and the pauses that are asked for are respected. Two changes were made to the search for people, before any face was compared: photos are drawn at random among the years of a person, because the first ones all came from the same year, and a person needs photos of at least 4 different years.

7. 2026-12-30. No new photo read. **Speed and free search, described only**: [speed](results/speed.txt), on a Mac with an M4, and [search](results/search.txt).
   - The 8-bit picture file reads a photo in 29 ms with 4 threads and takes 287 MB of memory. AuraFace reads a face in 50 ms. YuNet looks at a photo in 7 ms.
   - The 8-bit text part takes 1.1 GB of memory once loaded, the 16-bit one 1.7 GB. **It has no place in an app that stays open**: load it for one search, then let it go. The 92 fixed texts take 0.3 MB.
   - The 8-bit text part finds 92 to 94 % of the same first 20 photos as the 16-bit one. French and English agree for 66 %. In French, "cat", "church", "fireworks" and "sunset" look right to the eye. "Birthday cake" and "bride and groom" are mixed with other things, but these collections hold few of them.

8. 2026-12-30. No exam opened, no face compared. **Gathering, the rest.**
   - **People for the faces**: 87 were found, not 90. The exam has its 60 (30 recent, 30 long life). Training has 27 (12 recent, 15 long life) instead of 30, because the planned birth years, with at most 8 people each, gave no more.
   - **Pauses**: the image server asked for more pauses of 10 minutes, even with one image at a time. It accepts about 450 images an hour. The program now waits 6 seconds between two images.
   - **Order**: the faces of training come first, then the photographers of the exam, then the faces of the exam. The last ones are of no use if training says that Windows would not gain.
   - **Labels of Vision for the signs of the exam** are read by the program of study 3, as they were for training. The list of labels is the same.
