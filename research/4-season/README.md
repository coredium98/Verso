# 4. Season, and other signs of time

**Question.** When the date is lost, what can the picture tell: a year, a period, a season? A partial answer is welcome: "possibly a Christmas, between 1984 and 1990".

**State on 2026-12-29.** First look on training photos. Nothing here is in the app. The study of faces and years, confirmed on a test, is in [study 2](../2-year-of-a-face/README.md).

## Season

4,735 public photos of 71 photographers, where the camera gives the true month.

| What is seen                       | Result                                                                                              | Decision          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------- |
| Snow, when it is clear             | 30 of 37 photos from December to March, 16 photographers. These months hold 28 % of all the photos. | Worth trying      |
| Christmas tree, decorations, Santa | 6 of 6 in December or January, 4 photographers. 2 of 2 when it is as sure as for snow.              | Worth trying, few |
| Pumpkin                            | 2 of 2 in October, one photographer                                                                 | Too few to tell   |
| Beach                              | 17 of 37 from June to September                                                                     | Says nothing      |
| A model that always answers        | 31 % right among four seasons. Always saying summer is right for 34 %.                              | Refused           |

Snow counts when Vision is 70 % sure, the other signs when it is 30 % sure. With 30 %, snow gives 44 photos of 63. These limits were looked at on the same photos, so they have to be confirmed on others.

The seasons are turned around for the photographs taken south of the equator, but the place is not known for the 40 photographers of study 1. The places are not in `photos.csv`, so another run will differ a little.

Verso should name a season only when it sees a clear sign, and say nothing otherwise.

## Age

Today a birth year is only a limit: the photo cannot be older than the person. The age that a face shows, with the birth year, should give a shorter period, above all for children. This was not measured. It needs a way to read the age of a face, with a license that allows it in Verso.

## Traps

- **Black and white is not a date.** One recent event can have both color and black-and-white photos.
- **A beach is not the summer**, because people travel.

## Still to try

- The birth date of a contact, when the person allows it.
- Things of a period: cars, clothes, televisions.
- A calendar that can be read in the picture.

## Files

[`code/season.py`](code/season.py) reads the photos of study 3. Run it like the scripts of that study, with `research/3-same-event/code` added to `PYTHONPATH`. What it printed is in [`results/season.txt`](results/season.txt).
