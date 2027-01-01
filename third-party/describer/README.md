# The program that describes photos

Verso can propose a sentence about a photo. The program below comes with Verso and runs on this computer: no photo is sent anywhere.

| Part                                                                    | Made by          | License                                                   | What it does                       |
| ----------------------------------------------------------------------- | ---------------- | --------------------------------------------------------- | ---------------------------------- |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) b13865, not modified | The ggml authors | [MIT](LICENSE-llama.cpp.txt)                              | Runs the model                     |
| LLVM OpenMP, on Windows only                                            | The LLVM project | Apache 2.0 with LLVM exceptions, in `LICENSE-LLVM-OpenMP` | Shares the work between processors |
| Visual C++ runtime, on Windows only                                     | Microsoft        | Distributable code of Visual Studio                       | llama.cpp needs it                 |

## The model is not in Verso

The model, [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) by the Qwen team of Alibaba, is under the Apache 2.0 license. It takes 3.4 GB, so Verso only downloads it from Hugging Face when a person asks for it, and checks the files before it uses them. The settings can remove it.

## What is not known

- The page of Qwen3.5 does not list the pictures and texts that it learned from.
- It can be wrong about what it sees. Verso gives it the names and the place that the photo already has, refuses a sentence with another name or a number, and never writes it without the person.

The comparison with three other models is in [`research/11-photo-descriptions`](https://github.com/coredium98/Verso/tree/main/research/11-photo-descriptions).
