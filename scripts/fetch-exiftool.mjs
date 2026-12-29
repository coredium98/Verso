#!/usr/bin/env node
/**
 * Fetches the pinned ExifTool build that Verso bundles, and refuses anything whose checksum
 * differs from the one published on https://exiftool.org.
 *
 * Usage: node scripts/fetch-exiftool.mjs [macos|windows]   (default: the current platform)
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const VERSION = "13.71";
const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE = path.join(ROOT, ".cache", "exiftool");

const BUILDS = {
  macos: {
    archive: `Image-ExifTool-${VERSION}.tar.gz`,
    sha256: "1311af6c025f3bb998a73c874a29df5684e99b2aa2f6c6cac975fa5d287bff85",
    folder: `Image-ExifTool-${VERSION}`,
    files: [
      ["exiftool", "exiftool"],
      ["lib", "lib"],
      ["README", "README"],
    ],
  },
  windows: {
    archive: `exiftool-${VERSION}_64.zip`,
    sha256: "5f3fbd6803f8e5850aa7c998e3d482b7c3cd6bd2729d642cfa3d7fd85953bd09",
    folder: `exiftool-${VERSION}_64`,
    files: [
      ["exiftool(-k).exe", "exiftool.exe"],
      ["exiftool_files", "exiftool_files"],
      ["README.txt", "README.txt"],
    ],
  },
};

/** The Windows archive marks its folders read-only, which would block copying and cleaning up. */
function makeWritable(directory) {
  fs.chmodSync(directory, 0o755);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) makeWritable(full);
    else fs.chmodSync(full, fs.statSync(full).mode | 0o200);
  }
}

/** The site chooses a mirror each time, and one of them is sometimes unreachable. */
async function download(url, attemptsLeft = 4) {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Download failed: HTTP ${response.status} for ${url}`);
    }
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    if (attemptsLeft <= 1) throw error;
    console.log(`${error}. Trying again...`);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    return download(url, attemptsLeft - 1);
  }
}

const platform = process.argv[2] ?? (process.platform === "win32" ? "windows" : "macos");
const build = BUILDS[platform];
if (!build) {
  console.error(`Unknown platform "${platform}" (expected macos or windows)`);
  process.exit(1);
}

const destination = path.join(CACHE, platform);
const stamp = path.join(destination, ".sha256");
if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === build.sha256) {
  process.exit(0);
}

const archive = path.join(CACHE, build.archive);
if (!fs.existsSync(archive)) {
  fs.mkdirSync(CACHE, { recursive: true });
  console.log(`Downloading ${build.archive}...`);
  const url = `https://sourceforge.net/projects/exiftool/files/${build.archive}/download`;
  fs.writeFileSync(archive, await download(url));
}

const actual = createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
if (actual !== build.sha256) {
  fs.rmSync(archive);
  console.error(`SHA-256 mismatch for ${build.archive} (expected ${build.sha256}, got ${actual})`);
  process.exit(1);
}

const staging = fs.mkdtempSync(path.join(CACHE, "unpack-"));
try {
  // bsdtar ships with macOS and Windows 10+, and reads both tar.gz and zip archives.
  const tar =
    process.platform === "win32"
      ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "tar";
  execFileSync(tar, ["-xf", archive, "-C", staging], { stdio: "inherit" });
  makeWritable(staging);
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  for (const [from, to] of build.files) {
    fs.cpSync(path.join(staging, build.folder, from), path.join(destination, to), {
      recursive: true,
    });
  }
  fs.writeFileSync(stamp, build.sha256);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
console.log(`ExifTool ${VERSION} is ready in ${path.relative(ROOT, destination)}`);
