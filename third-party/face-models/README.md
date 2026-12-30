# The face models of Verso for Windows

Verso finds and compares faces on this computer. No photo and no face is sent anywhere.

| Part                                                            | Made by          | License                             | What it does                           |
| --------------------------------------------------------------- | ---------------- | ----------------------------------- | -------------------------------------- |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) 1.32.0 | Microsoft        | [MIT](LICENSE-ONNX-Runtime.txt)     | Runs the two models                    |
| [YuNet](https://github.com/opencv/opencv_zoo), file of May 2026 | Shiqi Yu, OpenCV | [MIT](LICENSE-YuNet.txt)            | Finds the faces                        |
| [AuraFace](https://huggingface.co/fal/AuraFace-v1) v1           | fal              | [Apache 2.0](LICENSE-AuraFace.txt)  | Tells if two faces are the same person |
| Visual C++ runtime, on Windows only                             | Microsoft        | Distributable code of Visual Studio | ONNX Runtime needs it                  |

**One change was made**: the numbers of AuraFace are stored on 16 bits instead of 32, to halve its size. [`scripts/fetch-face-models.mjs`](https://github.com/coredium98/Verso/blob/main/scripts/fetch-face-models.mjs) makes this file from the original.

## What is not known

- **AuraFace**: its page says that it was trained on "a commercial dataset", without naming it. It warns that some ethnicities may be less well recognized.
- **YuNet**: it was trained on WIDER FACE, public photos of the web. The terms of these photos could not be read.

## How well it works

Measured on public photos of 60 people, with 1 wrong pair accepted in 1,000: 79 % of the pairs of photos of one person are found, but only 48 % when 20 years or more separate them. The details are in [`research/7-open-models`](https://github.com/coredium98/Verso/tree/main/research/7-open-models). Verso only proposes a name, and the person decides.
