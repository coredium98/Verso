# The photos

What was gathered for the studies, how, and what it cannot tell. The lists are in the `photos.csv` of each study.

## Why

To measure how Verso groups and dates photos without using anybody's private photos. No public set was found that has whole collections, true times and a license that allows this use.

## What is in it

A row is one photo. For studies 1 and 3, a **photographer** is one collection: up to 8 events of 4 to 12 photos, and up to 24 photos of other days that belong to no event. The photographers of people that were found last have up to 16 events of 4 to 20 photos, and 48 such photos.

| Study               | Part            | People | Photos | Events |
| ------------------- | --------------- | ------ | ------ | ------ |
| 1. Same event       | training        | 15     | 990    | 120    |
|                     | validation      | 7      | 449    | 55     |
|                     | test            | 18     | 1,199  | 138    |
| 2. Year of a face   | training        | 16     | 290    |        |
|                     | validation      | 10     | 161    |        |
|                     | test            | 22     | 413    |        |
| 3. Same event again | train           | 19     | 1,333  | 152    |
|                     | people          | 16     | 1,127  | 125    |
|                     | validation      | 12     | 838    | 93     |
|                     | test            | 32     | 2,195  | 249    |
| 7. Open models      | exam, events    | 40     | 2,773  | 313    |
|                     | training, faces | 27     | 378    |        |
|                     | exam, faces     | 60     | 815    |        |
| 8. Age of a face    | training        | 60     | 336    |        |
|                     | validation      | 18     | 214    |        |
|                     | exam            | 100    | 851    |        |
|                     | children        | 81     | 162    |        |

Study 8 also trains on the people of study 7 and on 18,351 faces of [FairFace](https://github.com/joojs/fairface) (CC BY 4.0), whose ages were judged by people. Its children are 40 for training, 9 for validation and 32 for the exam, under 18 on the photo and adults today. Many photos were left out later, because no face or not the right one was found.

Study 9 has no training of its own: it uses the people of studies 7 and 8, once open. Its exam is 60 other public figures, born between 1870 and 1995 and photographed during 25 years or more, with one photo for each year (684 photos).

Study 3 also trains on the 40 photographers of study 1, called `dev` in the scripts. In study 3, the part `people` served only for training, and its results use the first 12. [Study 5](5-same-event-paper/PROTOCOL.md) keeps these 12 in training. It splits the others, and those still to be found, between training, validation and test.

Some photos could not be downloaded, so a script can count a few less.

## Where it comes from

- [Wikimedia Commons](https://commons.wikimedia.org), free licenses only. Images are reduced to 1,280 pixels.
- Study 1 and 3: accounts found with search words, then kept when the photos have a camera date and make enough events. A photographer is the author named on the page, not only the account.
- Study 2: public figures who have one category for each year, taken in the order of a hash of their name.
- Study 7: 40 new photographers found like those of study 3, and public figures with a category for each year. Half of these were born in 1996 or later, the others have photos over 25 years or more. They are 18 or older on every photo.
- The part of each person is a hash of the name, fixed before looking at the photos. The part `people` was the exception in study 3: all its photographers went to training. Study 5 corrects this.
- In study 3, up to half of the events of a new photographer are returns to a place already photographed on another day. Study 1 failed on those.

## What is true

- **Same event**: photos of one author with less than 3 hours between two of them. Days that differ by 2 or more are other events. The rest is not judged, because nobody can say.
- **Year of a face**: the year of the category. A photo whose own date disagrees is left out.
- The camera can be wrong. Its date was not checked by hand.

## Columns

| Column                     | Meaning                                                  |
| -------------------------- | -------------------------------------------------------- |
| `part`                     | `train`, `people` (training only), `validation`, `test`  |
| `photographer`, `person`   | A number inside the study                                |
| `event`, `photo`           | Place in the collection. They give the name of the file. |
| `kind`                     | `event`, or `alone` when the photo belongs to no event   |
| `taken_at`, `year`         | The answer. Models never see it.                         |
| `commons_title`, `licence` | The page on Wikimedia Commons, and its license           |

## What it cannot tell

- Family life: at the time of the first look, only 7 % and 11 % of the photos of the first two groups of study 3 show a face that Verso reads, and 44 % for the photographers of people.
- Old prints: the photos of studies 1 and 3 are digital, mostly from 2010 or later.
- The world: the people come from search words and from who publishes on Wikimedia Commons.
- Skin tone, age and gender were not recorded, so a difference between groups of people would not be seen.

## Do not

- Use it to recognize or follow the people in the photos.
- Publish face prints made from it.
- Use the parts `validation` and `test` of study 3 as an exam. They were opened on 2026-12-30, for study 5.
- Use the exam of study 7 as an exam again. It was opened on the same day. Those of studies 8 and 9 were opened on 2026-12-31.
