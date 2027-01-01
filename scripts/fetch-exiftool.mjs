#!/usr/bin/env node
/**
 * Fetches the pinned ExifTool build that Verso bundles, and refuses anything whose checksum
 * differs from the one published on https://exiftool.org.
 *
 * Usage: node scripts/fetch-exiftool.mjs [macos|windows]   (default: the current platform)
 */

import fs from "node:fs";
import path from "node:path";
import { askedPlatform, download, prepare, unpack } from "./lib/bundled-files.mjs";

const VERSION = "13.71";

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

const platform = askedPlatform(BUILDS);
const build = BUILDS[platform];

await prepare("exiftool", platform, build.sha256, async (staging) => {
  const url = `https://sourceforge.net/projects/exiftool/files/${build.archive}/download`;
  const content = await download({ url, name: build.archive, sha256: build.sha256 });
  unpack(content, build.archive, staging);
  makeWritable(staging);
  return build.files.map(([from, to]) => [path.join(staging, build.folder, from), to]);
});
