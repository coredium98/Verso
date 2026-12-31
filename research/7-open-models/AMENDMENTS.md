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

9. 2026-12-30. No photo of the exam read. **Faces, on training.** [Everything printed](results/faces-training.txt), [settings](results/faces-settings.txt).
   - **A mistake of the measuring program, fixed.** The Mac reads a photo at 1280 pixels at most, and its boxes were not brought back to the size of the file. On tall photos, the same face seemed to be at two places and the photo was left out. 141 photos count now, instead of 93. Nothing in the app is concerned.
   - Pairs of the same person found, with 1 wrong pair in 1,000, on 25 people:

     | System                         | Found  | Against the Mac      |
     | ------------------------------ | ------ | -------------------- |
     | Mac today                      | 82.9 % |                      |
     | Mac without ArcFace            | 10.9 % | -72.1 (-80.7, -47.5) |
     | Windows today                  | 2.8 %  | -80.1 (-87.5, -69.7) |
     | **Candidate: YuNet, AuraFace** | 76.2 % | -6.7 (-13.0, +9.9)   |
     | To understand: YuNet, ArcFace  | 88.7 % | +5.8 (-0.7, +13.8)   |

   - Against Windows today the candidate gains 73.4 points (66.6 to 88.1). **The exam of the faces will be opened.**
   - Verso on Windows finds the face on only 45 of the 141 photos.
   - AuraFace is weaker with many years between two photos: 36 % with 30 years or more, against 60 % for the Mac. In black and white, 54 % against 79 %. Family prints are like this.
   - **Settings**: the published ones are kept. Reading the face and its mirror gives 82.0 %, but the interval goes from -1.6 to +9.0. YuNet reads the photo at 640 pixels: at 1280 it finds no more faces.
   - **One more hypothesis, written before the exam**: on a Mac, ArcFace does better when the face is straightened with the five points of YuNet than with the two eyes of Vision. Confirmed if the whole interval is above zero on the recent people, and if the long lives do not say the opposite. It would call for a study of its own, not for a change in the app.
   - **Fixed for the exam**: the programs and the limits have their [fingerprints](results/faces-frozen.txt). The limits of training are applied to the exam too, to see if they hold.

10. 2026-12-30. No photo of the exam read. **ArcFace on a PC, its license, and the years between two photos.** Asked by the person who asked for Verso, before the exam of the faces.
    - **The license of ArcFace: section 2 was incomplete.** Only the page of the file had been read. Two more pages change the picture. This is not legal advice.

      | Page                                                                                                                                             | What it says                                                                                                              |
      | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
      | [ONNX Model Zoo](https://huggingface.co/onnxmodelzoo/arcfaceresnet100-11-int8), the file                                                         | Apache 2.0. Trained on a refined MS-Celeb-1M, 3.8 million photos of 85,000 people. Nothing about the terms of the photos. |
      | [InsightFace](https://github.com/deepinsight/insightface#license), whose list has a set of that exact size                                       | The training data "and the models trained with these data" are for "non-commercial research purposes only".               |
      | [Peng and others, 2021](https://arxiv.org/abs/2108.02922), who read the first license of MS-Celeb-1M                                             | Only for "non-commercial research". They call its effect on trained models ambiguous.                                     |
      | [Irish Times, 2019](https://www.irishtimes.com/business/technology/microsoft-quietly-deletes-largest-public-face-recognition-data-set-1.3916825) | Microsoft took the photos off the web in June 2019.                                                                       |

      So the file carries an open license, but the photos behind it did not. It does not meet the wish for open data. Whether the ONNX file was trained by InsightFace or by someone else is not written.

    - **One more system**: YuNet and the 8-bit file of ArcFace (66 MB) for a PC, called "Candidate 2" in the results. It is measured like the others. Its license is a separate decision.
    - **On training**, 25 people, 1 wrong pair in 1,000:

      | System                      | All the pairs | 20 years apart or more (76 pairs, 9 people) | 30 or more (58 pairs, 8 people) |
      | --------------------------- | ------------- | ------------------------------------------- | ------------------------------- |
      | Windows today               | 2.8 %         | 0.0 %                                       | 0.0 %                           |
      | YuNet and AuraFace          | 76.2 %        | 39.5 % (24.4 to 73.5)                       | 36.2 % (24.4 to 70.0)           |
      | YuNet and ArcFace, on a PC  | 87.1 %        | 69.7 % (49.5 to 94.7)                       | 69.0 % (47.1 to 96.2)           |
      | Mac today                   | 82.9 %        | 64.5 % (49.5 to 88.9)                       | 60.3 % (46.9 to 94.4)           |
      | YuNet and ArcFace, on a Mac | 88.7 %        | 75.0 % (54.7 to 95.1)                       | 74.1 % (51.7 to 97.1)           |

    - ArcFace takes 29 ms a face on this Mac, AuraFace 58.
    - **Written before the exam**: the exam prints the pairs with 0 to 9, 10 to 19, 20 to 29, 30 or more, and 20 or more years, with intervals and with the share of wrong pairs. ArcFace is said to be better for family albums if the whole interval of its gain over AuraFace is above zero with 20 years or more, among everybody.
    - **What this cannot settle**: only the long lives have photos 20 years apart, and they are famous people. ArcFace learned from famous people and may have seen them. Its lead there may be too good. The recent people have no such pairs. Only a family can tell.

11. 2026-12-30. **The exam of the events stopped before any result, and was started again.** The program printed no score and saved none: it stopped while asking the released app for its groups. Two readings were wrong.
    - The index of Windows was empty for the 40 collections. The reader went through a link to the folder, recognized no photo, and said nothing. It now refuses a collection that is not complete.
    - On the Mac, collection 07 had 2 photos in its index out of 76. It was read again, and all 76 are there.
    - All 40 collections were then checked: as many photos in both indexes as in the folder. The candidate, its threshold and the program of the exam did not change.

12. 2026-12-30. **The exam of the events and of the signs, opened once.** 40 new photographers, 2,773 photos. [Events](results/events-exam.txt), [signs](results/signs-exam.txt).

    | By date       | Links found           | Wrong links          |
    | ------------- | --------------------- | -------------------- |
    | Windows today | 1.0 % (0.4 to 1.6)    | 11.4 % (0.0 to 29.6) |
    | **SigLIP 2**  | 22.3 % (16.4 to 28.4) | 5.0 % (2.0 to 9.2)   |
    | Mac today     | 29.8 % (22.5 to 37.3) | 4.3 % (1.7 to 8.0)   |
    - **Windows: SigLIP 2 is confirmed** for events. It finds 21.3 points more (15.7 to 27.1), with at most 10 % wrong links in the three orders.
    - **Mac: Apple Vision stays.** SigLIP 2 finds 7.5 points fewer (-10.0 to -5.2), and the whole interval is below zero.
    - In a mixed folder, both say nothing, as decided in study 5.
    - **Snow, as November to April: confirmed.** 95 right of 97, from 11 photographers. These months hold 47 % of the photos.
    - **Christmas: not confirmed.** 6 right of 6, but 10 photos were needed. **Halloween: not confirmed.** Only one photo.

13. 2026-12-30. **The exam of the faces, opened once.** 60 new people, 815 photos, 283 of them with one clear face for both finders. [Everything printed](results/faces-exam.txt). Every system had read every photo before the opening. Pairs of the same person found, with 1 wrong pair in 1,000:

    | System                         | All the pairs | Recent people | 20 years apart or more | 30 or more            |
    | ------------------------------ | ------------- | ------------- | ---------------------- | --------------------- |
    | Pairs, people                  | 816, 58       | 528, 28       | 64, 15                 | 37, 10                |
    | Windows today                  | 1.5 %         | 1.7 %         | 0.0 %                  | 0.0 %                 |
    | YuNet and AuraFace             | 79.3 %        | 78.4 %        | 48.4 % (27.1 to 72.5)  | 37.8 % (10.8 to 67.7) |
    | **YuNet and ArcFace, on a PC** | **88.0 %**    | **91.1 %**    | 92.2 % (80.3 to 97.6)  | 91.9 % (81.2 to 100)  |
    | Mac today                      | 84.1 %        | 84.7 %        | 81.2 % (68.3 to 91.5)  | 81.1 % (61.1 to 97.1) |
    | YuNet and ArcFace, on a Mac    | 89.0 %        | 90.9 %        | 92.2 % (82.0 to 98.0)  | 91.9 % (81.8 to 100)  |
    - **Windows: both candidates are confirmed.** On the recent people, AuraFace gains 76.7 points (63.9 to 87.2) and ArcFace 89.4 (83.9 to 93.5).
    - **ArcFace is better than AuraFace.** By 12.7 points on the recent people (3.2 to 23.7), whom it has most likely never seen. By 43.8 points with 20 years or more (19.0 to 63.2), which meets the rule for family albums. Those are famous people, so this second lead may be too good.
    - **Mac: ArcFace stays.** AuraFace is at -6.2 points on the recent people (-20.2 to +10.9). It is not settled, so nothing changes.
    - **The five points of YuNet on a Mac: not confirmed.** +6.2 points on the recent people (-3.5 to +18.7).
    - **The limits of training hold**: 0.306 for AuraFace gives 1.0 wrong pair in 1,000, 0.271 for ArcFace on a PC gives 0.7.
    - AuraFace depends more on its limit. Set on the long lives alone, it finds 68.8 % of the pairs with 20 years or more, against 92.2 % for ArcFace.
    - Photos with several faces were left out, 374 of 815. So nothing is known about groups, which are common in a family.
    - **What is left to decide is the license** (entry 10), not the figures.

14. 2026-12-30. **An 8-bit file of AuraFace: the rule, written before the first try.** Asked by the person who asked for Verso. The normal file weighs 261 MB in the installer. Everything is measured on the faces of training. The exam is not opened again.
    - **Kept only if the loss is under 1 point** against the normal file in each of these groups, each file with its own limit of 1 wrong pair in 1,000: all the pairs, 20 years apart or more, 30 or more, black and white.
    - The groups are small: 58 pairs with 30 years or more. One lost pair is already 1.7 points. So the rule really says: no pair lost in the hard groups.
    - The scales of the 8-bit numbers are set on faces that serve in no pair: those of the photos with several faces.
    - If it fails, the normal file goes in the installer.

15. 2026-12-30. **The lighter files of AuraFace, on training.** [Everything printed](results/auraface-lighter.txt). Three files were tried. Points lost or won against the normal file:

    | File                        | Size   | All the pairs | 20 years or more | 30 or more | Black and white | Rule    |
    | --------------------------- | ------ | ------------- | ---------------- | ---------- | --------------- | ------- |
    | 8-bit, widest scales        | 66 MB  | -0.9          | -1.3             | 0.0        | -2.6            | not met |
    | 8-bit, without the extremes | 66 MB  | -0.2          | -2.6             | -3.4       | -3.5            | not met |
    | **Stored on 16 bits**       | 130 MB | 0.0           | 0.0              | 0.0        | 0.0             | met     |
    - **The 8-bit files are refused.** The average hid the loss in black and white.
    - **The third file is taken.** Its numbers are only stored on 16 bits, and the calculation stays the one of the normal file. Every vector is the same to four decimals. It takes no less memory once loaded.

16. 2026-12-30. **How strict to be when a whole folder is grouped, written before looking.** The limits of the exams (0.306 and 0.271) compare two photos, with 1 wrong pair in 1,000. A folder with 2,000 faces has 2 million pairs, so the app has to be stricter. The Mac uses 0.48 to recognize someone who has a name, and 0.50 on average with 0.40 at least inside a group.
    - **Rule**: AuraFace and the 8-bit ArcFace get the values that are as far from the likeness of two different people as those of the Mac, counted in standard deviations, on the faces of training.
    - Then the faces of training are grouped the way the app does it. The values are kept if the share of wrong pairs inside the groups is at most that of the Mac plus 1 point. If not, they go up by steps of 0.02.

17. 2026-12-30. **The limits for a whole folder, on training.** [Everything printed](results/group-limits.txt).

    | Model           | Someone with a name | Average of a group | Least in a group | Pairs found in groups | Wrong |
    | --------------- | ------------------- | ------------------ | ---------------- | --------------------- | ----- |
    | Mac today       | 0.48                | 0.50               | 0.40             | 52.6 %                | 0 %   |
    | **AuraFace**    | 0.44                | 0.45               | 0.37             | 36.3 %                | 0 %   |
    | ArcFace on a PC | 0.47                | 0.49               | 0.39             | 51.5 %                | 0 %   |
    - Both meet the rule. With 25 people only, 0 % does not promise 0 % in a family.
    - **A weakness of ArcFace, on the Mac too.** Two faces of one photo are two people, and training has 2,209 such pairs. ArcFace puts 14 of them above its limit, AuraFace none. They are faces that are very blurred, or printed with the dots of a newspaper: ArcFace sees the blur and the dots. The lead of ArcFace was measured on clear faces only.

18. 2026-12-30. **The code of the app against the study, on training.** The app does everything again in Rust. Compared on the 141 faces that serve in the pairs: [AuraFace](results/app-faces.txt) finds 76.7 % of the pairs against 76.2 %, with 0.8 wrong pair in 1,000 against 1.0. The 8-bit ArcFace finds 85.7 % against 87.1 %, with 0.8 wrong against 1.0. What is left comes from colors rounded by one unit.
    - A first version gave less alike vectors. When half of a side falls between two whole numbers, Python rounds to the even one and Rust rounded up: the photo was one line taller. The app now rounds like the study.
    - The library `ort` let the system choose the processor by itself. AuraFace then took 1.6 GB of memory instead of 0.6. The app now asks for the main processor, like the study.
    - A folder with the 378 photos of training gives 109 groups of faces. Three join photos from the folders of two public figures, and each of them shows one person who was in both.
    - Both were run on a Mac. The 8-bit ArcFace may answer differently on the processor of a PC.

19. 2026-12-30. **Which way is up, on training.** [Everything printed](results/turned.txt). The app offers to turn a photo that was scanned on its side. Before, it looked for a face in the turned photo. YuNet also finds faces that lie on their side, so this was wrong for 7 upright photos of 95. Now the mouth has to be under the eyes.
    - With a face that is at least 0.8 sure: 1 upright photo of 95 is turned for nothing among the photos of public figures, and 2 of 334 among other photos. Of the photos turned on purpose, 86 of 95 and 54 of 334 are put right, none is put wrong. Most of the 334 show no face.
    - 0.8 was chosen on these photos, so the real share of errors may be a little higher.

20. 2026-12-30. **The events and the snow in the code of the app, against the study, on training.** [Everything printed](results/app-events.txt). `app_events.rs` runs the app itself, with the frozen model. The same model judges the photos that taught it, so these figures only compare two programs. The exam was not opened again.
    - By date, the app finds 25.3 % of the links with 5.1 % wrong, against 26.8 % and 4.9 %. Mostly in order, 10.9 / 2.5 against 11.2 / 2.8. Mixed, both say nothing. The two agree on 5,461 of the 6,087 links that at least one of them makes, and on which folders are silent, except one of 243.
    - What is left comes from the photo itself: the app opens and shrinks a JPEG with other code. Changing the pixels by one shade at random gives the same distance between the vectors (0.997) as the one between the app and the study. The 8-bit file is that sensitive.
    - Snow: 29 photos are named by both, 2 by the app only, 1 by the study only, of 5,929.

21. 2026-12-30. **ONNX Runtime had its telemetry on during this study.** The official files of version 1.32.0 [have it on by default](https://github.com/microsoft/onnxruntime/blob/v1.32.0/docs/Privacy.md). The programs here did not turn it off, so messages may have gone to Microsoft from the computer of the study: its kind of processor and system, and the name of the models and how long they ran. According to the source, they hold no picture and no result. The programs now turn it off before the start, and the app does too.
