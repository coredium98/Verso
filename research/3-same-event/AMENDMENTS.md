# Amendments

Every decision, in the order it was made, with what was already known. "The user" is the person who asked for
Verso. Four notes about a private collection are shortened or left out here: 9, 11, 12 and 13. "Claude" is the AI agent that
ran the study.

1. Written on 2026-12-29, before any result of this study was seen. Clues are added ONE AT A TIME.
   a) Each clue alone.
   b) Start with the best one. Try each other clue, one at a time, on top of the ones kept.
   Keep the one that improves the most, only if the 95 % interval of the gain over the
   photographers is above 0 and the mean gain is 0.005 or more. Repeat until none passes.
   c) After each addition, try to remove each clue kept before. If nothing is lost
   (mean loss below 0.002), it leaves.
   d) When none passes alone, try the clues two by two: some only help together.
   e) The same path is run again five times, each time without one fifth of the photographers,
   and scored on that fifth. This gives the honest gain, and shows which clues are always chosen.
   f) Removing each clue from the final set tells what it is worth there.
   Measure: average precision on pairs, one value for each photographer, same photographers and
   same folds for every comparison. All of this on TRAINING only.
2. The final set is then compared once on VALIDATION with the picture alone and with all the clues.
3. 2026-12-29 18:05, no new photographer analyzed. The first list of search words ended at 33
   photographers, with only 5 in validation. New words are added. The search stops at 60 or more
   photographers with at least 12 in validation, and at 80 in any case. The split by hash and the
   way to choose the photos do not change.
4. 2026-12-29, after reading guides on training models (scikit-learn, Google tuning playbook and
   Rules of ML, "Fine-tuning can distort pretrained features"), before any clue was added and before
   any new photographer was analyzed. Added to the plan, all on TRAINING:
   a) Hard examples: pairs of the same place on different days count more in training. Tried as one
   change, kept only under the rule of amendment 1.
   b) Learning curve: the same model with 10, 20, 30 and 40+ photographers. If it still climbs, more
   photographers are worth more than more clues.
   c) Mistakes are looked at one by one before a new clue is invented.
   d) The final choice between sets is made on GROUPS (links found and wrong), not on pairs only.
   e) A stronger picture model (DINOv2 small, frozen) is a candidate like any clue, if the user
   agrees to download it. It replaces or joins the Apple print only under the same rule. No
   fine-tuning: about 50 photographers are too few.
   f) Each measure is repeated with 5 other splits of the folds, to know what is only chance.
5. 2026-12-29, before any of it was tried. Stacking is a candidate against one single model:
   - Experts, each one with its own clues: PLACE (picture, background, details, DINOv2), PEOPLE
     (faces, clothes, number), CONTENT (objects, words), MOMENT (light, colors), ORDER (neighbors).
   - Each expert gives a probability. The final model learns the weight of each one (logistic). It
     only sees predictions made for photographers that the expert was not fitted on.
   - An expert that sees nothing (no face, no person) says so, and its weight goes to the others.
   - Compared, on the same folds: plain average of the experts; learned weights; one single model
     with all the clues. Two within 0.005: the simpler one.
6. The user agreed to the download of DINOv2 small (ONNX) and of ONNX Runtime.
7. 2026-12-29 18:35. Only 5 % of the photos of the 40 old photographers show a face that Verso reads,
   so they cannot tell what faces and clothes are worth. The clues are therefore studied on ALL the
   training photographers: the 40 old ones and the 19 new ones, found with words about people.
   Results are also given apart for pairs where both photos have a face. If faces remain rare,
   more training photographers with people are looked for; validation and test do not change.
8. Hard examples: a pair of two different events is hard when the photos were taken less than 1 km
   apart on days 2 or more apart, or when it is among the 5 % most alike of its collection (Apple
   print). Tried weights: 1 (as now), 3, 10. Judged on groups, one weight for everything.
9. 2026-12-29. A private collection of scanned prints is the FINAL EXAM, on one Mac only.
   - Never used to train, to choose a clue, a weight or a threshold. Opened once, after the public
     test, with the frozen model. No picture is looked at by Claude: only counts come out.
   - Originals are read only. Nothing about them is published without the owner's agreement.
   - It says whether it works for one real family. The publishing rule stays the public test.
     [Shortened in the public copy.]
10. Only 16 % of the photos of the old photographers show a person. More TRAINING photographers are
    looked for, whose photos mostly show people. They go to training whatever their hash, and nobody
    already in validation or test is taken. A photographer is kept when, on 8 photos drawn at
    random, at least 4 show a person. Validation and test stay as they were drawn.
11. [Private: how the final exam is drawn. Left out of the public copy.]
12. [Private: how its pairs are counted. Left out of the public copy.]
13. 2026-12-29. As many public photos as needed may be taken, and the working copies are deleted once
    the work is over. Originals of the final exam are never deleted. The clues are first added one at a
    time on the 40 old and 19 new training photographers, then the same run is done again with the
    photographers of people. [Shortened in the public copy.]
14. 2026-12-29 19:32, before they were tried. Result so far on 59 training photographers: DINOv2, colors
    and details are kept; the learning curve is flat from 10 photographers. Two new clues follow from
    the mistakes (same KIND of thing somewhere else):
    a) same_thing: DINOv2 patches that choose each other in the two photos (mutual nearest), how alike
    they are and how many keep the same layout. Same object against same kind of object.
    b) learned: DINOv2 and Apple vectors where the differences usual INSIDE an event are turned down
    (within-event whitening), fitted inside each fold only.
    Same rule: one at a time on top of the kept ones.
15. 2026-12-29 19:36. Kept: learned patches (+0.0094, 95 % CI +0.0060 to +0.0128). Not kept: same thing.
    Now measured on training: the released calculation (1.32.0) on the same photographers, and the
    three orders (mixed, mostly in order, in order) with the neighbor clue, weighted by how orderly
    the pile is, as in the first study.
16. 2026-12-29 19:40, validation and test not read yet. On 59 training photographers, cross-validated:
    found / wrong, app of today against new (Apple print, colors, details, learned projection, neighbors,
    threshold 0.70): mixed 3.9/15.5 -> 4.4/9.6; mostly 8.8/7.2 -> 12.1/6.0; in order 13.8/5.9 -> 32.7/9.6.
    DINOv2 brings nothing more on groups: it leaves (simpler, and no 88 MB in the app).
    These thresholds were chosen on the same photographers, so the figures are a little too good.
17. PROPOSED publishing rule, to be decided by the user before validation and test are read:
    at most 10 % wrong in each of the three orders; in order: more links than the app of today, 95 % CI
    above 0; mixed: not more wrong links than today and no clear loss of links (CI not wholly below 0).
    Until the user decides, the first rule stands (mixed: more links, CI above 0).
18. 2026-12-29, two ideas from the user, on training, same folds:
    a) interactions: products of clues (place x person, place x colors, place x neighbors, all of them).
    b) personal model: 30 % of the photos of a person already identified (event known). The general
    weights are the start, and the person's own pairs pull them, more or less strongly. Scored only
    on pairs where at least one photo is not identified. Against the general model on the same pairs.
19. 2026-12-29 19:50. Results of 18, training, cross-validated.

- Products of all the clues: kept. In order +0.0306 on pairs (95 % CI +0.0219 to +0.0391), groups 32.7 -> 41.1 %
  found with at most 10 % wrong; mixed unchanged. Place x person: nothing seen, too few faces to tell;
  tried again with the photographers of people.
- Personal model, 30 % identified: light pull +0.0014 mixed and +0.0143 in order, medium pull -0.0001 and
  +0.0320, hard pull -0.0253 mixed. Leaning on identified photos +0.0088 mixed, +0.0185 in order.
  Both go on (light or medium pull, and leaning), measured on groups before the choice.

20. 2026-12-29, validation and test not read. The user accepts the rule of 17. It is now the publishing rule.
    The user also asks, for the app: say which clues decided, and how much; offer several choices when it
    is not clear; give only what is known (a year alone is a fine answer); never invent.
    Consequence: with equal results, the model whose parts can be explained wins (logistic over trees).
21. All interactions, one change at a time, on training: products of two with faces and clothes in;
    products of three; trees (any interaction); trees and products averaged.
22. 2026-12-29 19:55. Result of 21: products of two, C 0.01, are kept. Products with people, products of
    three, trees and the average bring no clear gain on groups in the three orders, and the mixed pile gets
    worse with trees. The study is done again with the photographers of people before validation is read.
23. 2026-12-29 20:00. The list of words for photographers of people ended at 12 (44 % of their photos have a
    face that Verso reads). The study is done with these 12 and the 59, looking at both groups apart. More
    are looked for with new words; they join only if they are complete before validation is read.
    Added clue: same_age, how alike the faces of one same person are in the two photos (person x age).
24. 2026-12-29 20:05. The user asks whether more photos have an impact. Target raised from 20 to 40
    photographers of people. Curve measured: scored on the photographers of people, each one left out,
    trained on 0, 3, 6, 11 others of people, with and without the 59; same with fewer photos for each.
    First result (23): faces, outfits, number and size do not help, also among photographers of people.
25. 2026-12-29 20:12. Result of 24. More photographers of people: small gain when they join the 59 (mixed
    +0.004, 95 % CI +0.001 to +0.007; in order +0.002, not clear). More photos for each photographer: clearly
    better (in order 0.763 with a quarter, 0.798 with half, 0.814 with all), though a thinner pile also
    breaks the neighbors, so part of this may not be real. Faces do not help, even when trained only on people.
    So the new photographers of people have up to 16 events and 48 photos alone (before: 8 and 24).
    It also shows how wrong links grow in a bigger pile, which is closer to a real collection.
26. 2026-12-29, idea from the user. One event can hold color and black-and-white photos. On training, in each
    collection, 15 % of the events and 15 % of the other photos are turned to gray. Asked: what does the
    model of 22 lose; does training with such copies repair it; does "one of the two is gray" as a clue,
    with the colors of such a pair made neutral, help more. Kept only if photos in color lose nothing.
27. 2026-12-29 20:20. Result of 26: the clue and the training with gray copies are kept. Photos in color lose
    nothing (pairs +0.0009 mixed, +0.0002 in order). With gray photos: pairs +0.029 mixed, +0.027 in order;
    groups in order 34.4 -> 42.2 %; links between a color and a gray photo 15 -> 30 % found.
    A first run was wrong: a photographer was in both halves that fit the projection and the weights
    (bw_leak.py). It made the correction look harmful (-0.03 in color). Fixed by splitting by person.
28. 2026-12-29, after an outside review of these pages, validation and test not read. Written before the new
    results. What the review found, checked and true:
    a) "In order" was not the order of time: the photos of an event follow each other, but the events were in
    a random order and every photo alone came at the end. A roll or a box is not like that. A new condition,
    BY DATE, puts every photo at its place in time. It replaces "in order" in the publishing rule and in training.
    b) The black-and-white clue was given which photos had been turned to gray. Now it is decided from the
    picture, with the calculation that Verso already uses (`is_monochrome` in `look.rs`), for every photo. Half of
    the gray copies get the tint of an old print.
    c) The current model was only measured with the best threshold of each order. Now one threshold for all.
    It is also chosen without the photographers it is applied to, to see how much the choice flatters.
    d) Amendment 4f was not done: five other splits of the photographers.
    e) The learned projection of the Apple picture was kept with +0.0044, below the 0.005 of amendment 1. Each part
    of the current model is removed in turn: learned projection, colors, details, neighbors, products, gray.
    A part whose removal loses less than 0.002 on pairs in every order, and nothing on groups, leaves.
    f) Also reported: the interval of the wrong links, and the share of photographers above 10 %.
29. 2026-12-29 20:33. Result of 28, on 71 training photographers. Validation and test not read.

- Found / wrong with one threshold (0.74), against the app of today: mixed 4.6 / 9.9, against 4.3 / 19.6;
  mostly in order 14.6 / 5.5, against 9.6 / 10.6; by date 33.0 / 9.8, against 14.3 / 12.8. The 42 % of 19 was
  flattered: photos in an easier order, and the best threshold of each order.
- Threshold chosen without the photographers it is applied to: 3.8 / 9.9, 13.3 / 5.4, 30.1 / 10.1. So a
  threshold that keeps 10 % on some people can pass 10 % on others. On VALIDATION it must keep 8 %, as the
  protocol says. The 10 % is for the test.
- Gray decided from the picture: all the 1323 photos turned to gray are seen, and 151 others. With gray photos, by
  date, 28.6 % of the links are found, against 24.8 % without this part. Photos in color lose nothing.
- Each part removed in turn costs more than 0.002 on pairs in at least one order. They all stay, the learned
  projection too (-0.004 to -0.010). DINOv2 stays out for its size: it is worth 0.012 on pairs, and no gain was
  seen on groups.
- Five other splits: pairs move by 0.002 at most. On groups too, except one split where the threshold jumps to
  0.96 and almost nothing is found. The way to choose the threshold is fragile. To be looked at before the freeze.
- Leak checks (audit.py): with shuffled answers the score is 0.071 to 0.074, chance is 0.069. A photographer
  who is also in training scores 0.03 higher, which is what a leak would be worth here.

30. 2026-12-29, before the run. Question of the user: how do we know that what failed was tested well, on the right
    photos? The clues were refused on top of DINOv2, in the old order, or on 12 photographers of people. So each
    refused clue is added again to the current model, alone and multiplied by the place and the neighbors, on
    TRAINING with every photographer of people that is ready. Measured: all the pairs, the photographers of people
    only, and the pairs where both photos show a face.
    Controls: a clue made of noise must not help. Clues invented with the true answer inside, weak on purpose,
    must be found, or the method cannot see a useful clue.
    Verdict, on the mixed order and by date. HELPS: gain of 0.005 or more, 95 % interval above 0. USELESS HERE: the
    whole interval is below +0.005. NOT SETTLED: anything else. Nothing enters the model from this run alone.
31. 2026-12-29. The trial of 30 was NOT run. The user decided to start again with one plan, as a paper would, with a
    hypothesis to confirm or refuse. This study stops here, on training. Its validation and test photos were
    never analyzed. They serve for the new study.
32. 2026-12-30, after a second outside review. Validation and test not read, nothing trained. The gray copies of 26 and
    28 were made with the answer: 15 % of the events were turned whole. "Both are gray" is then seen in 15.8 % of the
    pairs of one event and 7.4 % of the others, and "only one is gray" in 22.0 % and 41.1 %. The model gets both. The
    gain of 27 and 29 on gray photos cannot be trusted. The shuffled answers did not show it, because audit.py only
    reads the photos in color. Not corrected here: this study is stopped. Study 5 corrects it.
