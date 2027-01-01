#!/usr/bin/env node
/**
 * Fetches ONNX Runtime and the open models that Verso bundles on Windows, and refuses anything
 * whose checksum is not the one written here.
 *
 * Usage: node scripts/fetch-local-models.mjs [macos|windows]   (default: the current platform)
 * The macOS files only serve to run the tests on a Mac.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE = path.join(ROOT, ".cache", "local-models");
const NOTICES = path.join(ROOT, "third-party", "local-models");

const RUNTIME = "https://github.com/microsoft/onnxruntime/releases/download/v1.32.0";
const RUNTIMES = {
  macos: {
    url: `${RUNTIME}/onnxruntime-osx-arm64-1.32.0.tgz`,
    sha256: "8ddca23f532b9d4fbb279ba9b08dab6c0ac94fdc9aec2eb44a1db7049216c043",
    folder: "onnxruntime-osx-arm64-1.32.0",
    library: ["lib/libonnxruntime.1.32.0.dylib", "libonnxruntime.dylib"],
  },
  windows: {
    url: `${RUNTIME}/onnxruntime-win-x64-1.32.0.zip`,
    sha256: "aaa1d04fcf86bd31e84b90bc0cbde80e632bd0720dcc5d8ba05c4fe45c09d127",
    folder: "onnxruntime-win-x64-1.32.0",
    library: ["lib/onnxruntime.dll", "onnxruntime.dll"],
  },
};
const YUNET = {
  url: "https://media.githubusercontent.com/media/opencv/opencv_zoo/26cc381e4d2594bb9f47a26eb8fd96c94a13660d/models/face_detection_yunet/face_detection_yunet_2026may.onnx",
  sha256: "ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0",
};
const AURAFACE = {
  url: "https://huggingface.co/fal/AuraFace-v1/resolve/af6d057c9b0ec4071d4c49c80e3539258798b609/glintr100.onnx",
  sha256: "a7933ea5330113b01c9b60351d8f4c33003f145d8470ac5f0e52ee2effe25c60",
};
const SIGLIP2 = {
  url: "https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/dedd1e35000301332db9d8d769b3c0f9d5af72ad/onnx/vision_model_int8.onnx",
  sha256: "0dd31785a2713f1113ef2272472165c69d580473dae38d7b47568ac587795e70",
};
const TINYASR =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/e536ec4abc61625b162a37275b9bdb6b23c1cc5d/models";
/** The dictation. Each file also knows other languages, which Verso does not use. */
const DICTATION = {
  "dictation-fr.tzf": {
    url: `${TINYASR}/fr-de.tzf.gz`,
    sha256: "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226",
  },
  "dictation-en.tzf": {
    url: `${TINYASR}/en-ru-uk.tzf.gz`,
    sha256: "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53",
  },
  "silero_vad.onnx": {
    url: `${TINYASR}/silero_vad.onnx.gz`,
    sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
  },
};
/** AuraFace once its numbers are stored on 16 bits. */
const AURAFACE_16_BITS = "0f752b0dcf677b45a22da0038c8e2035a853748f1a650ccaa7fb6543481ae0cc";

/** ONNX Runtime does not start without them, and a new Windows does not have them. */
const VISUAL_C = ["msvcp140.dll", "msvcp140_1.dll", "vcruntime140.dll", "vcruntime140_1.dll"];

const sha256 = (content) => createHash("sha256").update(content).digest("hex");

function check(name, content, expected) {
  const actual = sha256(content);
  if (actual !== expected) {
    throw new Error(`SHA-256 mismatch for ${name} (expected ${expected}, got ${actual})`);
  }
  return content;
}

async function download({ url, sha256: expected }, attemptsLeft = 4) {
  const name = path.basename(url);
  try {
    console.log(`Downloading ${name}...`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return check(name, Buffer.from(await response.arrayBuffer()), expected);
  } catch (error) {
    if (attemptsLeft <= 1) throw error;
    console.log(`${error}. Trying again...`);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    return download({ url, sha256: expected }, attemptsLeft - 1);
  }
}

// An ONNX file is a list of numbered fields (Protocol Buffers). Only these ones are read here.
const GRAPH = 7;
const [NODE, INITIALIZER] = [1, 5];
const TENSOR = { dims: 1, type: 2, name: 8, values: 9 };
const [FLOAT, HALF] = [1, 10];
const [NUMBER, BYTES] = [0, 2];

function readNumber(buffer, start) {
  let [value, at, unit] = [0, start, 1];
  for (;;) {
    const byte = buffer[at++];
    value += (byte & 127) * unit;
    unit *= 128;
    if (byte < 128) return [value, at];
  }
}

/** Every field, with its content and its original bytes. */
function readFields(buffer) {
  const fields = [];
  for (let at = 0; at < buffer.length;) {
    const start = at;
    let key, value;
    [key, at] = readNumber(buffer, at);
    const kind = key % 8;
    if (kind === NUMBER) {
      [value, at] = readNumber(buffer, at);
    } else if (kind === BYTES) {
      let length;
      [length, at] = readNumber(buffer, at);
      value = buffer.subarray(at, at + length);
      at += length;
    } else {
      at += { 1: 8, 5: 4 }[kind];
    }
    fields.push({ id: Math.floor(key / 8), value, raw: buffer.subarray(start, at) });
  }
  return fields;
}

function writeNumber(value) {
  const bytes = [];
  for (; value >= 128; value = Math.floor(value / 128)) bytes.push((value % 128) | 128);
  return Buffer.from([...bytes, value]);
}

function writeField(id, value) {
  if (typeof value === "number") {
    return Buffer.concat([writeNumber(id * 8 + NUMBER), writeNumber(value)]);
  }
  const content = Buffer.from(value);
  return Buffer.concat([writeNumber(id * 8 + BYTES), writeNumber(content.length), content]);
}

/** Rounds to the nearest number on 16 bits, and to the even one when two are as near. */
function halves(values) {
  const floats = new Float32Array(new Uint8Array(values).buffer);
  const out = Buffer.alloc(floats.length * 2);
  floats.forEach((value, index) => {
    const size = Math.abs(value);
    const power = Math.max(Math.floor(Math.log2(size || Number.MIN_VALUE)), -14);
    const steps = size / 2 ** (power - 10);
    const below = Math.floor(steps);
    const rest = steps - below;
    const rounded = below + (rest > 0.5 || (rest === 0.5 && below % 2 === 1) ? 1 : 0);
    // A number that rounds up to the next power of two moves to it by itself.
    const bits = rounded + (power + 14) * 1024;
    if (bits >= 0x7c00) throw new Error(`${value} does not fit on 16 bits`);
    out.writeUInt16LE(bits + (value < 0 || Object.is(value, -0) ? 0x8000 : 0), index * 2);
  });
  return out;
}

/** Stores the numbers on 16 bits. A step added at the start gives them back on 32 bits. */
function storeOn16Bits(model) {
  const casts = [];
  const fields = readFields(model).map((field) => {
    if (field.id !== GRAPH) return field.raw;
    const graph = readFields(field.value).map((part) => {
      if (part.id !== INITIALIZER) return part.raw;
      const tensor = readFields(part.value);
      const get = (id) => tensor.find((entry) => entry.id === id)?.value;
      const [values, name] = [get(TENSOR.values), String(get(TENSOR.name))];
      if (get(TENSOR.type) !== FLOAT || !values || values.length < 1024) return part.raw;
      const [stored, to] = [`${name}_16_bits`, [writeField(1, "to"), writeField(3, FLOAT)]];
      casts.push(
        writeField(
          NODE,
          Buffer.concat([
            writeField(1, stored),
            writeField(2, name),
            writeField(3, `${name}_cast`),
            writeField(4, "Cast"),
            // An attribute that holds a whole number has the type 2.
            writeField(5, Buffer.concat([...to, writeField(20, 2)])),
          ]),
        ),
      );
      return writeField(
        INITIALIZER,
        Buffer.concat([
          ...tensor.filter((entry) => entry.id === TENSOR.dims).map((entry) => entry.raw),
          writeField(TENSOR.type, HALF),
          writeField(TENSOR.name, stored),
          writeField(TENSOR.values, halves(values)),
        ]),
      );
    });
    return writeField(GRAPH, Buffer.concat([...casts, ...graph]));
  });
  return Buffer.concat(fields);
}

/** bsdtar ships with macOS and Windows 10+, and reads both tgz and zip archives. */
function unpack(archive, destination) {
  const tar =
    process.platform === "win32"
      ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "tar";
  execFileSync(tar, ["-xf", archive, "-C", destination], { stdio: "inherit" });
}

/** The folder of Visual Studio whose files may be given with a program. */
function visualCFolder() {
  const programs = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  const finder = path.join(programs, "Microsoft Visual Studio", "Installer", "vswhere.exe");
  const options = ["-latest", "-products", "*", "-property", "installationPath"];
  const studio = execFileSync(finder, options, { encoding: "utf8" }).trim();
  const versions = path.join(studio, "VC", "Redist", "MSVC");
  const folders = fs
    .globSync("*/x64/Microsoft.VC*.CRT", { cwd: versions })
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (folders.length === 0) throw new Error(`No Visual C++ runtime in ${versions}`);
  return path.join(versions, folders.at(-1));
}

const platform = process.argv[2] ?? (process.platform === "win32" ? "windows" : "macos");
const runtime = RUNTIMES[platform];
if (!runtime) {
  console.error(`Unknown platform "${platform}" (expected macos or windows)`);
  process.exit(1);
}

const destination = path.join(CACHE, platform);
const stamp = path.join(destination, ".sha256");
const version = sha256(fs.readFileSync(import.meta.filename));
if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === version) {
  process.exit(0);
}

fs.mkdirSync(CACHE, { recursive: true });
const staging = fs.mkdtempSync(path.join(CACHE, "unpack-"));
try {
  const [archive, yunet, auraface, siglip2, ...dictation] = await Promise.all(
    [runtime, YUNET, AURAFACE, SIGLIP2, ...Object.values(DICTATION)].map((file) => download(file)),
  );
  const archiveFile = path.join(staging, path.basename(runtime.url));
  fs.writeFileSync(archiveFile, archive);
  unpack(archiveFile, staging);
  const unpacked = path.join(staging, runtime.folder);

  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  const [library, libraryName] = runtime.library;
  const copies = [
    [path.join(unpacked, library), libraryName],
    [path.join(unpacked, "LICENSE"), "LICENSE-ONNX-Runtime.txt"],
    [path.join(unpacked, "ThirdPartyNotices.txt"), "NOTICES-ONNX-Runtime.txt"],
    ...fs.readdirSync(NOTICES).map((name) => [path.join(NOTICES, name), name]),
  ];
  if (platform === "windows" && process.platform === "win32") {
    const folder = visualCFolder();
    copies.push(...VISUAL_C.map((name) => [path.join(folder, name), name]));
  }
  for (const [from, name] of copies) fs.copyFileSync(from, path.join(destination, name));
  fs.writeFileSync(path.join(destination, "yunet.onnx"), yunet);
  fs.writeFileSync(path.join(destination, "siglip2.onnx"), siglip2);
  Object.keys(DICTATION).forEach((name, index) => {
    fs.writeFileSync(path.join(destination, name), gunzipSync(dictation[index]));
  });
  const smaller = check("AuraFace on 16 bits", storeOn16Bits(auraface), AURAFACE_16_BITS);
  fs.writeFileSync(path.join(destination, "auraface.onnx"), smaller);
  fs.writeFileSync(stamp, version);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
console.log(`The local models are ready in ${path.relative(ROOT, destination)}`);
