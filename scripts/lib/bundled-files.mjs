/** What the scripts that fetch the bundled programs and models share. */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..", "..");

export const sha256 = (content) => createHash("sha256").update(content).digest("hex");

export function check(name, content, expected) {
  const actual = sha256(content);
  if (actual !== expected) {
    throw new Error(`SHA-256 mismatch for ${name} (expected ${expected}, got ${actual})`);
  }
  return content;
}

/** Refuses a file whose checksum is not the expected one. A site is sometimes unreachable. */
export async function download({ url, name = path.basename(url), sha256: expected }, tries = 4) {
  try {
    console.log(`Downloading ${name}...`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return check(name, Buffer.from(await response.arrayBuffer()), expected);
  } catch (error) {
    if (tries <= 1) throw error;
    console.log(`${error}. Trying again...`);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    return download({ url, name, sha256: expected }, tries - 1);
  }
}

/** bsdtar ships with macOS and Windows 10+, and reads both tar.gz and zip archives. */
export function unpack(content, name, destination) {
  const archive = path.join(destination, name);
  fs.writeFileSync(archive, content);
  const tar =
    process.platform === "win32"
      ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "tar";
  execFileSync(tar, ["-xf", archive, "-C", destination], { stdio: "inherit" });
}

/** The platform that the command line asks for, or else the one that runs. */
export function askedPlatform(builds) {
  const platform = process.argv[2] ?? (process.platform === "win32" ? "windows" : "macos");
  if (!builds[platform]) {
    console.error(`Unknown platform "${platform}" (expected ${Object.keys(builds).join(" or ")})`);
    process.exit(1);
  }
  return platform;
}

/**
 * Fills `.cache/<name>/<platform>` unless this version is already there. `fill` receives a folder
 * that is removed afterwards, and gives the files to keep: `[from, name]`.
 */
export async function prepare(name, platform, version, fill) {
  const cache = path.join(ROOT, ".cache", name);
  const destination = path.join(cache, platform);
  const stamp = path.join(destination, ".sha256");
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === version) return;

  fs.mkdirSync(cache, { recursive: true });
  const staging = fs.mkdtempSync(path.join(cache, "unpack-"));
  try {
    const files = await fill(staging);
    fs.rmSync(destination, { recursive: true, force: true });
    fs.mkdirSync(destination, { recursive: true });
    for (const [from, to] of files) {
      // A library is often a link to the file that has its version in its name.
      fs.cpSync(from, path.join(destination, to), { recursive: true, dereference: true });
    }
    fs.writeFileSync(stamp, version);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  console.log(`${name} is ready in ${path.relative(ROOT, destination)}`);
}

/** A new Windows does not have these files, and many programs do not start without them. */
const VISUAL_C = ["msvcp140.dll", "msvcp140_1.dll", "vcruntime140.dll", "vcruntime140_1.dll"];

/** The files of Visual Studio that may be given with a program. Only Windows has them. */
export function visualCFiles() {
  if (process.platform !== "win32") return [];
  const programs = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  const finder = path.join(programs, "Microsoft Visual Studio", "Installer", "vswhere.exe");
  const options = ["-latest", "-products", "*", "-property", "installationPath"];
  const studio = execFileSync(finder, options, { encoding: "utf8" }).trim();
  const versions = path.join(studio, "VC", "Redist", "MSVC");
  const folders = fs
    .globSync("*/x64/Microsoft.VC*.CRT", { cwd: versions })
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (folders.length === 0) throw new Error(`No Visual C++ runtime in ${versions}`);
  return VISUAL_C.map((name) => [path.join(versions, folders.at(-1), name), name]);
}
