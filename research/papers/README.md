# The papers

What the study of [the same event](../5-same-event-paper/PROTOCOL.md) is built on, and what each paper changed in the plan.

**The PDF files are not here.** They belong to their publishers, and this repository is public. The ACM papers say that posting them on a server needs a permission, and a free copy of one of them on Zenodo was removed after a request. Git ignores everything else in this folder, so a reader can keep their own copies next to these notes.

| Paper                                                                                                                                                                                 | Read                | Used for                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------- |
| Becker, Naaman, Gravano. [Learning similarity metrics for event identification in social media](https://doi.org/10.1145/1718487.1718524). WSDM 2010                                   | In full             | The method                                                  |
| Petkos, Papadopoulos, Kompatsiaris. [Social event detection using multimodal clustering and integrating supervisory signals](https://doi.org/10.1145/2324796.2324825). ICMR 2012      | In full             | The method                                                  |
| Cooper, Foote, Girgensohn, Wilcox. [Temporal event clustering for digital photo collections](https://doi.org/10.1145/1083314.1083317). ACM TOMM 1(3), 2005                            | In full             | The comparison                                              |
| Kapoor, Narayanan. [Leakage and the reproducibility crisis in machine-learning-based science](https://doi.org/10.1016/j.patter.2023.100804). Patterns 2023                            | Parts               | The checks for a leak                                       |
| Kapoor and others. [REFORMS](https://doi.org/10.1126/sciadv.adk3452). Science Advances 2024. Read in its [free 2023 version](https://arxiv.org/abs/2308.07832)                        | Checklist and parts | What to report                                              |
| Witsenboer. [Master's thesis](https://cs.ru.nl/masters-theses/2021/M_Witsenboer___Image_based_time_synergy.pdf), Radboud 2021                                                         | Parts               | The closest work: photos in order, no times                 |
| Bossard, Guillaumin, Van Gool. [Event recognition in photo collections with a stopwatch HMM](https://doi.org/10.1109/ICCV.2013.151). ICCV 2013                                        | In full             | Related work, and a set of family albums that we cannot use |
| Miao, Xue, Hong. [Multimodal semantics-based supervised latent Dirichlet allocation for event classification](https://doi.org/10.1109/MMUL.2021.3077915). IEEE MultiMedia 28(4), 2021 | Parts               | Related work only                                           |

## Becker, Naaman and Gravano, 2010

**What they did.** Two photos are compared by title, description, tags, time and place. A classifier learns from these likenesses whether they come from the same event. A threshold then makes the groups. Data from Flickr: 270,425 photos of 9,515 events, and a second set of 594,946 photos of 24,958 events.

**What they found.** Learning how to combine the clues beats the best single clue: B-Cubed is 0.816 for logistic regression, against 0.770 for all the text together. Logistic regression and a support vector machine are not clearly different. On the second set, a simpler combination came first.

**What we take.**

- A logistic regression on the likenesses, then groups with a threshold.
- The threshold is chosen on validation photos, never on the test.
- Clues alone are a comparison.
- Their two measures, NMI and B-Cubed, are reported next to ours.

**What is different.** They have words and times, and we have neither. They do not use the picture at all. They split by date of upload, and do not say whether one author can be on both sides. Every photo in their data belongs to an event. Ours also has photos that belong to none.

## Petkos, Papadopoulos and Kompatsiaris, 2012

**What they did.** A classifier learns "same group, yes or no" from pairs of photos of known events. Its answers then group new events. Clues: time, place, tags and picture. Data: 2,074 photos of 36 events, split in two at random, ten times.

**What they found.** NMI is 0.95 at best, against 0.86 for a method that does not learn from known events.

**What we take.** The same idea: known events teach how to group new ones.

**What we do not repeat.**

- Their best figures come from settings tried on the very events that are scored. Averaged over all the settings, NMI is 0.69. Ours are fixed before the test.
- They split by event, so one author could be on both sides. We split by photographer.
- They only group photos known to belong to an event. When they added about 3,000 random photos, more and more of them looked like the same group. So we keep photos that belong to no event, and we also test larger folders.

## Cooper, Foote, Girgensohn and Wilcox, 2005

**What they did.** Two personal collections, 1,036 and 413 photos, sorted by their time. The program looks for the places where one event ends and another starts, from the time alone, or from the time and the picture.

**What they found.** With their best method, the picture adds nothing to time: F-score 0.843 with time alone and 0.84 with both on the first collection, 0.89 and 0.864 on the second. With two quicker methods, the picture helps or changes nothing. They write that the likeness of pictures is generally less reliable than time.

**What it changes for us.** This is the most important lesson. When photos are in order, the order may do almost all the work. Study 3 saw a sign of it: by date, the place in the folder is worth 0.254 on pairs, and the colors 0.007. So the new plan compares our model with **the place in the folder alone**. This was missing. If the pictures add nothing to it, we have to say so.

**What is different.** They have the exact times. With two collections, they cannot say how much results change from one person to another. Four of the methods they compare were tuned by hand on the photos that are scored.

## Bossard, Guillaumin and Van Gool, 2013

**What they did.** They ask another question: what kind of event does this album show, among 14 kinds such as a birthday, Christmas or a wedding? Each album is already one event. They gathered 807 personal albums from Flickr, 61,364 photos with their times. The model sees an event as several moments, and uses the time between two photos to guess when the moment changes.

**What they found.** 56 % of the albums get the right kind, against 41 % when each photo is judged alone. Knowing the time between photos adds 2 points to the same model without it. That is 3 albums out of 140, and no interval is given.

**What we learn from it.**

- One event holds moments that look very different, and two birthdays of two families look alike. So the picture alone can miss a true link and propose a false one. Study 3 saw the second case: the same kind of thing, somewhere else.
- The time and the order bring something that the picture does not have. This goes in the same direction as Cooper 2005.
- Order alone already helps without time gaps: their HMM without time gaps reaches 53.6 % against 51.4 % for unordered sub-events (Table 2, p. 6).
- Real personal events are often much longer than 4 to 12 photos: averages are 54 photos for a birthday, 144 for a wedding and 190 for a road trip (Table 1, p. 3), across visually distinct sub-events (section 4.1, p. 3). A fixed short distance decay in the folder does not fit long, changing events well.
- Portraits, group photos and landscapes recur across many event types (section 1, p. 2), consistent with what study 3 observed for faces.
- Two references cited in their section 2 (p. 2) are noted for later reading (originals not yet opened): Cao, Luo, Kautz and Huang (IEEE TMM 2009) on splitting personal collections into hierarchical event and scene sub-sequences, and Cao, Luo and Huang (ACM MM 2008) on propagating labels inside a collection from multiple similarity cues.

**What it does not change.** The method needs to know where each event starts and ends, which is what we are looking for. It stays in the related work.

**About their photos.** They are much closer to a family than ours. But [their license](https://data.vision.ee.ethz.ch/cvl/datasets_extra/pec/license_agreement.txt) only allows non-commercial research, and forbids commercial use of the images and of anything derived from them. A model shipped in Verso could be seen as derived from them, so they are not used. Each PEC album is also a single event collected by keyword search across many Flickr users rather than a multi-event library from one photographer.

## Miao, Xue and Hong, 2021

It sorts posts into 10 large events that are known in advance, from words and pictures. Verso does not know the events in advance and has no words. It is another question, so the plan does not use its method.

## The eight types of leak, and REFORMS

Kapoor and Narayanan list eight ways in which a study can see the answers by accident. Each one has its line in the [protocol](../5-same-event-paper/PROTOCOL.md#8-no-leak). REFORMS is a list of 32 things to report, agreed by 19 researchers. The protocol says where each part is answered.
