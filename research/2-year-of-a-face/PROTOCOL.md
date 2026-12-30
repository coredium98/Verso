# Dating a photo from the faces: protocol, written on 2026-12-29 before anyone was chosen

Question: when a photo has no date, how often is the period that Verso gives right, how long is it,
and how much do the faces help?

## Data

- Wikimedia Commons, free licences, public figures who have their own categories by year
  ("Name in 1998"). The unit is the PERSON.
- People come from the lists "... by year by name". They are taken in the order of a hash of their
  name, so that nobody is picked by hand. Kept when photos exist for 12 different years or more, over
  25 years or more. Stop at 48 people.
- Split by another hash of the name, fixed now: below 0.35 training, below 0.55 validation, else test.
  Nobody is in two parts.
- At most one photo per year, at most 24 per person: two photos of the same event never help each
  other. The one of each year is the first by hash among the JPEG files with a free licence.
- Truth: the year of the category. A photo whose own date gives another year is left out.
- The face of the person: photos with exactly one face found. A face that looks like none of the
  others (best likeness below 0.15) is another person or a drawing, and is left out. Counted.
- Dates and names of files and categories are hidden. Nothing leaves this Mac. All photos and
  prints of faces are deleted after the measure.

## Conditions

- Each photo in turn loses its date. The person is named, as in Verso.
- MAIN: 10 dated photos of this person, taken at random; birth year unknown.
- Also: 5 dated photos, all of them; birth year known.
- Libraries: people of the same part, 4 at a time, in one library, as a family would be. The photos
  are directly in the watched folder: the folder says nothing.

## Compared

- Verso as it is; Verso without the face clue (same photos, same people); candidates.
- Candidates, fitted on TRAINING only: the same calculation with other settings; a direction of
  ageing learned across people, used relative to the dated photos of the person, alone or combined.
- Settings: highest mean log-likelihood of the true year, 5-fold by person in TRAINING. The choice
  between candidates and the final width of the periods: VALIDATION only, MAIN condition.

## Test

- Test photos are not analyzed before the choice is frozen (hash written down). Run once.
- Reported: share of photos with an answer, share of periods that hold the true year (Verso says
  80 %), median length, median error of the best year. Bootstrap over people, 10 000 draws.
- One number to compare: interval score at 80 % (length + 10 x distance when the year is outside);
  no answer counts as the whole possible range.
- Published as an improvement only if, on MAIN, the interval score is better than today (95 %
  interval of the difference excludes 0) AND at least 75 % of the periods hold the true year.
  If today's version holds less than 75 %, this is said to the user even when nothing is published.
