# Protocol: open models against what Verso uses today

**Written on 2026-12-30, before any model was run and before any new photo was gathered.** Every later decision goes to `AMENDMENTS.md`, with what was known at that moment.

## 1. The question

Can one set of open models, downloaded on demand, serve a Mac and a Windows PC, instead of what each one uses today?

| Role                   | Mac today                                       | Windows today                                             | Candidate                           |
| ---------------------- | ----------------------------------------------- | --------------------------------------------------------- | ----------------------------------- |
| Picture of a photo     | Apple Vision                                    | Colors and shapes, computed by Verso                      | SigLIP 2 base, 224 pixels           |
| Clear signs, season    | Labels of Apple Vision                          | None                                                      | SigLIP 2, compared with fixed words |
| Find a face            | Apple Vision                                    | Calculation of Verso                                      | YuNet                               |
| Recognize a face       | **ArcFace-R100**, in the app. Not Apple Vision. | 128 numbers of light, edges and colors, computed by Verso | AuraFace, `glintr100.onnx`          |
| Free search with words | Labels of Apple Vision only                     | None                                                      | SigLIP 2, with its text part        |

One against one. Two models with the same role are put together only for a large gain (section 6).

**A correction to what was asked.** The request was AuraFace against Apple Vision. On a Mac, Vision only finds the face. ArcFace compares it. So AuraFace is measured against ArcFace, which is what it would replace, and against the picture print of Vision, which Verso uses when ArcFace is missing.

## 2. Licenses, and what is not known

Accepted by the person who asked for Verso: code and weights under Apache 2.0 or MIT, with what is not known about the training data written down. Pages read on 2026-12-30.

| Model                                                                                                                                           | Code and weights | Training data, as its page says                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------- |
| [SigLIP 2](https://huggingface.co/google/siglip2-base-patch16-224), [ONNX](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX) | Apache 2.0       | WebLI, pictures and texts of the web. No license of the data is given.                              |
| [AuraFace](https://huggingface.co/fal/AuraFace-v1)                                                                                              | Apache 2.0       | "A commercial dataset", not named. The page warns that it may not cover all ethnicities.            |
| [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet)                                                             | MIT              | WIDER FACE. Its terms could not be read.                                                            |
| [ArcFace-R100](https://github.com/onnx/models/tree/main/validated/vision/body_analysis/arcface), **in the Mac app today**                       | Apache 2.0       | A refined MS-Celeb-1M: 3.8 million photos of 85,000 people. The license of the photos is not given. |

SFace is left out: its first repository shows no license. The files `scrfd_10g_bnkps.onnx`, `genderage.onnx`, `1k3d68.onnx` and `2d106det.onnx` of AuraFace are neither downloaded nor used.

**The public photos may have been seen.** These models learned from the web, and so, perhaps, from Wikimedia Commons. Nobody can check it from outside. ArcFace learned from celebrities, so it may know the public figures of this study. Section 4 limits this. Only a private collection answers it, and the one that is kept for the last exam stays closed.

## 3. Pictures: the photos of one event

**Training.** The 81 photographers of study 5. **Exam.** New photographers of Wikimedia Commons, never used, found like those of study 3: 40 are wanted, 30 at least. Their photos are read once, after everything is frozen.

**What changes.** Only the vectors: the whole photo and its nine tiles come from SigLIP 2 instead of Apple Vision. The nine tiles are means of the patches of one single reading, because nine more readings would be too slow on a PC. Clues, products, `C = 0.01`, groups, silence in a folder that does not look in order, and the way to choose the threshold are those of study 5.

Two files are tried on training: 16-bit (186 MB) and 8-bit (95 MB). The smaller one is taken if it finds at most 1 point fewer links by date.

**Measured**: links found and wrong links, mixed, mostly in order and by date, as in study 5.

## 4. Faces

**People.** Public figures with their own category by year on Wikimedia Commons, 18 or older on every photo, nobody from study 2. Up to 12 photos each, spread over their years. The split is a hash of the name. 30 people for training, 60 for the exam, half and half:

- **Recent**: born in 1996 or later, photos from 2017 on. MS-Celeb-1M is older, so ArcFace has most likely never seen them. A family is like this: nobody knows it.
- **Long life**: photos over 25 years or more. This is the case of family prints, but ArcFace may know these people.

**The face of the person.** A photo counts when Vision and YuNet both find exactly one face of 40 pixels or more, at the same place. So neither one is favored. What each one misses is counted apart.

**Each system works as it would in the app**, with its own way to find and straighten the face:

| System              | Finds and straightens | Compares                |
| ------------------- | --------------------- | ----------------------- |
| Mac today           | Vision, two eyes      | ArcFace                 |
| Mac without ArcFace | Vision, two eyes      | Picture print of Vision |
| Windows today       | Verso                 | 128 numbers             |
| **Candidate**       | YuNet, five points    | AuraFace                |
| To understand       | YuNet, five points    | ArcFace                 |

**Measured**: of all the pairs of photos of the same person, how many are found when one pair of different people out of 1,000 is wrongly joined. The threshold is the one of each system, on the same photos. Also shown: 1 out of 10,000, by number of years between the two photos, and in black and white. The threshold chosen on training is then applied to the exam, to see if it holds.

## 5. Clear signs and season

The vectors of the words are computed once and kept in a small file, so the app does not need the text part. The words are written before the exam, in English, and each sign is compared with ordinary things.

| Sign                      | Right when                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| Christmas                 | December or January                                                                      |
| Halloween                 | October, or November 1 to 7                                                              |
| Snow, as a sign of winter | December to March, June to September south of the equator                                |
| Season                    | The season of the month, turned around in the south                                      |
| Baby, child               | Photos of categories about babies and children, against adults whose birth year is known |

The limit of each sign is chosen on training: the lowest one with at least 95 % right. **A sign is confirmed** on the exam when at least 90 % are right, with 10 photos and 5 photographers at least. This is the rule of study 6, which refused snow. Signs are rare, so "not confirmed" is a likely answer.

**Free search** has no rule. It is only described: how well "sapin de Noël" and "Christmas tree" find the same photos, and if the 8-bit text part (283 MB) gives the same order as the 16-bit one (565 MB).

## 6. The decision

Intervals are at 95 %, over people drawn at random 10,000 times.

| Result on the exam                                                                                                          | What is proposed                        |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **Windows**: better than today with the whole interval above zero, and for events at most 10 % of wrong links in each order | The candidate, on demand                |
| **Mac**: the whole interval of the difference is above -3 points, with the same limit on wrong links                        | Same engine possible on both            |
| **Mac**: the whole interval is below zero                                                                                   | The Mac keeps what it has               |
| **Mac**: anything else                                                                                                      | Not settled. The Mac keeps what it has. |

For faces, the decision is made on the recent people. If the other group says the opposite, the answer is "not settled".

**Two models together**, on a Mac only: tried once on training. Kept only for 3 points or more with the whole interval above zero, on training and then on the exam.

**Going on.** The exam of a role is opened only if training shows that Windows would gain. For events, people of training are drawn again as in study 5, and the rule must be met 80 times in 100.

Nothing of this enters the app now. The result is a proposal. Speed and memory are measured on the Mac only: a PC has to be measured before anything is published for Windows.

## 7. What this study cannot say

- Photographers and public figures are not a family, and these are not scans of prints.
- Nobody under 18 is in the face part, so nothing is known about recognizing children.
- How each model does for each ethnicity is not measured.
- A conversion to Core ML could change the speed on a Mac. It is not tried.

## 8. Privacy

Photos are downloaded one at a time from Wikimedia Commons, and deleted at the end. No picture and no face print goes to the repository. Private photos are not used.
