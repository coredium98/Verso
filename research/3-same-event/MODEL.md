# The model of study 3

**Not released.** It is described here as it stands on 2026-12-29, before validation. The app uses the calculation of 1.32.0, in `crates/verso-core/src/photo_index/events.rs`.

## What it is for

Suggest which photos of a folder come from the same moment, when dates are missing. A person accepts or refuses each suggestion. It must not change a photo alone, and it does not recognize anybody.

## How it works

1. For two photos, eight clues:
   - the whole picture, as Apple Vision describes it, and what makes it different from the rest of the collection (2);
   - the colors of the background, in the same two ways (2);
   - the small parts of the picture that are the most alike, best and average (2);
   - the picture again, after a projection that turns down what usually changes inside one event (1);
   - how close the photos are in the folder, counted only as much as the folder looks in order (1).
2. All the products of two clues, squares included (36).
3. One more clue tells that only one of the two is in black and white, and one that both are. The picture itself tells which photos are gray, with the rule that Verso already uses. The colors of a pair with only one in color become neutral, before the products.
4. A logistic regression gives a probability. `C = 0.01`, each collection weighs the same.
5. Average-linkage grouping, with one threshold for every order of the photos. On training it is 0.74. A group has 3 photos or more.

It is trained on the three orders (mixed, mostly in order, by date) and on copies where some photos are in black and white. Code: `code/check.py`, which builds on `bw.py`, `inter.py`, `yours.py`, `size.py`, `learned.py`, `groups.py` and `pairs.py`.

## Results

See the [README](README.md). They come from training with cross-validation. The clues were chosen on the same people, so the test may be lower.

## Limits and risks

- It confuses the same place on two days, and two things of the same kind.
- When the photos are mixed, it finds about 4 % of the links. It stays silent much more than it helps.
- Its wrong links are at the limit of 10 %, and a third of the photographers are above it.
- Not measured: Windows, scanned prints, collections of thousands of photos, and differences between groups of people.
- The clues come from Apple Vision. Another version of macOS can change them.
- It does not use faces. They did not help.
- The gray copies it learned from follow the events, so it may join two gray photos too easily. In a folder where everything is black and white, this is a risk. Found on 2026-12-30, after the study stopped.

## What will be explained to the person

A logistic regression is a sum, so the part of each clue can be shown. How to show the products in plain words is still open.
