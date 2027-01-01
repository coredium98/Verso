#!/usr/bin/env node
/**
 * Fetches the pinned llama.cpp build that runs the model which describes photos. Verso bundles this
 * program; the model itself (3.4 GB) is only downloaded by the person who asks for it.
 *
 * Usage: node scripts/fetch-describer.mjs [macos|windows]   (default: the current platform)
 */

import fs from "node:fs";
import path from "node:path";
import {
  askedPlatform,
  download,
  prepare,
  ROOT,
  sha256,
  unpack,
  visualCFiles,
} from "./lib/bundled-files.mjs";

const VERSION = "b13865";
const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${VERSION}`;
const NOTICES = path.join(ROOT, "third-party", "describer");

const MAC_LIBRARIES = [
  ...["ggml", "ggml-base", "ggml-blas", "ggml-cpu", "ggml-metal", "ggml-rpc"],
  ...["llama", "llama-common", "mtmd"],
];
const WINDOWS_LIBRARIES = ["ggml", "ggml-base", "ggml-rpc", "ggml-vulkan"]
  .concat("libomp", "llama", "llama-common", "mtmd")
  .map((name) => `${name}.dll`);

const BUILDS = {
  macos: {
    url: `${RELEASE}/llama-${VERSION}-bin-macos-arm64.tar.gz`,
    sha256: "3c66f81d553a1727965b95798ad859924db0d38866ffb41ff2f146b4b2aee408",
    folder: `llama-${VERSION}`,
    isNeeded: (name) =>
      name === "llama-mtmd-cli" ||
      MAC_LIBRARIES.some((library) => name === `lib${library}.1.dylib`),
  },
  windows: {
    url: `${RELEASE}/llama-${VERSION}-bin-win-vulkan-x64.zip`,
    sha256: "de6308c8e95f087e4cd9189b1e26eb731738677f6e312f9fbd008eed10121305",
    folder: ".",
    // One library for each family of processors: the program chooses.
    isNeeded: (name) =>
      name === "llama-mtmd-cli.exe" ||
      name === "LICENSE-LLVM-OpenMP" ||
      WINDOWS_LIBRARIES.includes(name) ||
      /^ggml-cpu-.*\.dll$/.test(name),
  },
};

const platform = askedPlatform(BUILDS);
const build = BUILDS[platform];
const version = sha256(fs.readFileSync(import.meta.filename));

await prepare("describer", platform, version, async (staging) => {
  unpack(await download(build), path.basename(build.url), staging);
  const folder = path.join(staging, build.folder);
  const needed = fs.readdirSync(folder).filter(build.isNeeded);
  return [
    ...needed.map((name) => [path.join(folder, name), name]),
    ...fs.readdirSync(NOTICES).map((name) => [path.join(NOTICES, name), name]),
    ...(platform === "windows" ? visualCFiles() : []),
  ];
});
