# 11. Describing a photo

Can a model that stays on the computer write a caption in French, and use what Verso already knows about the photo? Number 10 is kept for the study on family photos.

**A first look, on 2027-01-01, not an exam.** Nothing was decided before, one reader (the agent who wrote the scripts) judged the answers. Qwen3.5-4B is in Verso since 1.56.0: see [below](#in-verso).

## What was compared

| Model            | Files                                                      | Licence    | Size   |
| ---------------- | ---------------------------------------------------------- | ---------- | ------ |
| Apple, macOS 27  | In the system                                              | Apple      | 0      |
| Qwen3.5-4B       | `ggml-org/Qwen3.5-4B-GGUF`, Q4_K_M, pictures in Q8_0       | Apache 2.0 | 3.4 GB |
| CapRL-Qwen3VL-4B | `internlm/CapRL-Qwen3VL-4B-GGUF`, Q4_K_M, pictures in Q8_0 | Apache 2.0 | 3.2 GB |
| MiniCPM-V-4.7-1B | `openbmb/MiniCPM-V-4.7-1B-gguf`, Q4_K_M, pictures in F16   | Apache 2.0 | 1.8 GB |

The last three ran in llama.cpp b13865, on a Mac with an M4 and 24 GB. Same 24 public photos ([photos.csv](photos.csv)), at most 1,024 pixels wide, same instructions, no randomness. For 12 of them, made-up facts were given too: first names, a place, an event, a date.

The answers were read with the models hidden and shuffled for each photo. **Good**: usable as it is. **To fix**: a small mistake, something missing, or clumsy French. **Wrong**: says something false, or is not French.

## Results, instructions in English

| Model            | Photo alone (24): good / to fix / wrong | With facts (12): good / to fix / wrong | Seconds per photo | Memory |
| ---------------- | --------------------------------------- | -------------------------------------- | ----------------- | ------ |
| Apple            | 14 / 5 / 5                              | 4 / 5 / 3                              | 0.9               | system |
| Qwen3.5-4B       | 15 / 4 / 5                              | **9 / 3 / 0**                          | 4.3               | 5.7 GB |
| CapRL-Qwen3VL-4B | 14 / 8 / 2                              | 9 / 2 / 1                              | 4.3               | 6.8 GB |
| MiniCPM-V-4.7-1B | 1 / 3 / 20                              | 0 / 2 / 10                             | 1.5               | 4.0 GB |

Without a graphics card, with 4 threads of the same Mac, Qwen3.5-4B takes 13 to 15 seconds per photo. An ordinary PC was not tried, and will probably be slower.

## What was learned

- **With facts, the two 4B models are far better than Apple**, which often leaves the date or the place out.
- **MiniCPM is out**: it mixes French, English and Chinese in the same sentence.
- **Every model can invent.** Christmas 1999 became "le 25 décembre 1999" for Apple and Qwen. CapRL put the uncle in the picture when the facts said that he is not in it. Qwen saw a baby and a child in a library.
- **Instructions in French made things worse**, with the date left out: with facts, Apple 3 / 2 / 7, Qwen 6 / 3 / 3, CapRL 8 / 1 / 3, MiniCPM 1 / 3 / 8. Apple added first names that nobody gave, and two models put a family in an empty dining room. These two changes were made together, so their effects cannot be told apart.

So a caption should be a proposal that a person accepts, Verso should write the date itself, and it should refuse an answer that holds a name or a number that it did not give.

## In Verso

Trials on a few of the same photos, while the feature was written, changed the instructions. They were not graded, so they are only observations.

- **The event is not given any more.** An empty dining room with the event "Famille Tremblay" got a family that poses. Said to be only a hint, the event was ignored. The people and the place are still given.
- **The date is not given either**: Verso has its own field for it.
- **At most 25 words.** Longer answers held more mistakes, and one photo lost both of its tries to them.
- Names and numbers that were not given are refused, then the model tries once more with the refused words. "Corvette" became "classic car".
- On the same Mac, an answer takes 5 to 8 seconds, and 12 while other photos are analyzed. No ordinary PC was tried.

A false thing without a name or a number, such as a baby who is not there, is not caught: the person must read the sentence.

## Limits

24 photos, one reader, one answer per photo. Few of them look like family photos, and none is an old print. The gap between Qwen and CapRL is too small to choose between them. The judgement of a photo alone is sometimes a matter of taste.

## To repeat it

`code/describe.py NAME MODEL PICTURES PORT` for each model, `code/DescribeWithApple.swift` on a Mac, then `code/blind.py`. They read `cases.json`, and `photos/01.jpg` to `24.jpg`. The grades are in `code/score.py`, and every answer in [results](results/answers-english.txt).
