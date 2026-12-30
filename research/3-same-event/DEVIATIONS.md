# What did not go as written

Checked on 2026-12-29, after an outside review of this folder.

- **Order of the photos.** The protocol says "in order". The scripts kept each event together but did not follow the true dates, so the task was too easy. Corrected by amendment 28. The trials before it use the old order, and are marked so in [the register](../experiments.csv).
- **Gray photos.** The first trials told the model which photos were gray. Corrected by amendment 28. The copies themselves also give a part of the answer away, see note 32.
- **Rule of 0.005.** The learned projection of the Apple picture brought +0.0044, less than amendment 1 asks for. The +0.0094 that decided was for DINOv2, which left later. Removing it from the current model costs 0.004 to 0.010, so it stays.
- **DINOv2.** Colors and details were chosen on top of DINOv2, then DINOv2 left. They were checked again without it: removing the colors costs 0.018, and the details 0.011, in mixed collections.
- **Other splits.** Amendment 4 asked for five other splits for each measure. Only the current model has them.
- **Stacking.** Amendment 5 planned an expert for the order of the photos. It was not tried.
- **Hard examples.** Amendment 8 planned the weights 3 and 10. Only 3 was tried, and judged on pairs first.
- **Settings.** The strength of the model (`C`) and of the projection were chosen on all of training, not inside each fold.
- **Size of validation.** The protocol wanted about 15 people and 60 new photographers. There are 12, and 63.
- **Frozen files.** The protocol was formatted for this repository, which changed its hash. The file as it was frozen is in [`results/protocol-as-frozen.txt`](results/protocol-as-frozen.txt).
