# The open models of Verso for Windows

Verso finds and compares faces, looks for the photos of one event, and writes what you say, on this computer. No photo, no face and no voice is sent anywhere, and the telemetry of ONNX Runtime is turned off before it starts.

| Part                                                                                                                                                                               | Made by                | License                             | What it does                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------- | ------------------------------------------------------------- |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) 1.32.0                                                                                                                    | Microsoft              | [MIT](LICENSE-ONNX-Runtime.txt)     | Runs the three models                                         |
| [YuNet](https://github.com/opencv/opencv_zoo), file of May 2026                                                                                                                    | Shiqi Yu, OpenCV       | [MIT](LICENSE-YuNet.txt)            | Finds the faces                                               |
| [AuraFace](https://huggingface.co/fal/AuraFace-v1) v1                                                                                                                              | fal                    | [Apache 2.0](LICENSE-AuraFace.txt)  | Tells if two faces are the same person                        |
| [SigLIP 2](https://huggingface.co/google/siglip2-base-patch16-224) base, [8-bit ONNX file](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX), picture part only | Google, ONNX Community | [Apache 2.0](LICENSE-SigLIP2.txt)   | Tells if two photos show the same place, and if there is snow |
| [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR), models `fr-de` and `en-ru-uk`                                                                                         | TinyASR                | [Apache 2.0](LICENSE-TinyASR.txt)   | Writes what a person says                                     |
| [Silero VAD](https://github.com/snakers4/silero-vad), as TinyASR gives it                                                                                                          | Silero Team            | [MIT](LICENSE-Silero-VAD.txt)       | Tells when someone speaks                                     |
| Visual C++ runtime, on Windows only                                                                                                                                                | Microsoft              | Distributable code of Visual Studio | ONNX Runtime needs it                                         |

**One change was made**: the numbers of AuraFace are stored on 16 bits instead of 32, to halve its size. [`scripts/fetch-local-models.mjs`](https://github.com/coredium98/Verso/blob/main/scripts/fetch-local-models.mjs) makes this file from the original.

TinyASR was trained mostly on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) by ESPnet ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)), the sound of YouTube videos that their authors shared under a Creative Commons license.

## What is not known

- **AuraFace**: its page says that it was trained on "a commercial dataset", without naming it. It warns that some ethnicities may be less well recognized.
- **SigLIP 2**: it was trained on WebLI, pictures and texts of the web gathered by Google. No license of these data is given.
- **TinyASR**: its page says "primarily" YODAS v3, without naming the rest. Verso only tried it on sentences read by synthetic voices: French was close to the dictation of Apple, with more mistakes in names. Accents of Quebec and older voices were not measured.
- **YuNet**: it was trained on WIDER FACE, public photos of the web. The terms of these photos could not be read.

## How well it works

Measured on public photos of 60 people, with 1 wrong pair accepted in 1,000: 79 % of the pairs of photos of one person are found, but only 48 % when 20 years or more separate them. The details are in [`research/7-open-models`](https://github.com/coredium98/Verso/tree/main/research/7-open-models). Verso only proposes a name, and the person decides.

With SigLIP 2, on public photos of 40 other photographers kept in order, 22 % of the pairs of photos of one event are found, and 5 % of the pairs in the proposed groups are wrong. Of 97 photos where it saw snow, 95 were taken in the cold season.
