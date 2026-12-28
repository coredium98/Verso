#!/usr/bin/env node
/**
 * Enterprise Semantic Versioning (SemVer 2.0.0) helper for Verso.
 * Synchronizes version across package.json, apps/web/package.json, package-lock.json,
 * apps/desktop-tauri/tauri.conf.json, the workspace Cargo.toml and Cargo.lock,
 * and apps/desktop-macos/Resources/Info.plist.
 *
 * Usage:
 *   node scripts/bump-version.mjs <major|minor|patch|auto|X.Y.Z> [commitMessage]
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

function writeJson(relPath, obj) {
  fs.writeFileSync(path.join(ROOT, relPath), `${JSON.stringify(obj, null, 2)}\n`, "utf8");
}

function detectBumpFromCommit(message) {
  const normalized = message.trim();
  if (/^[a-z]+(\([^)]+\))?!:/m.test(normalized) || /BREAKING[ -]CHANGE:/i.test(normalized)) {
    return "major";
  }
  if (/^feat(\([^)]+\))?:/m.test(normalized)) {
    return "minor";
  }
  return "patch";
}

function computeNextVersion(current, mode, commitMessage) {
  if (/^\d+\.\d+\.\d+$/.test(mode)) {
    return mode;
  }
  const [maj, min, pat] = current.split(".").map((n) => Number.parseInt(n, 10));
  if ([maj, min, pat].some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid current version: ${current}`);
  }
  const bump = mode === "auto" ? detectBumpFromCommit(commitMessage) : mode;
  if (bump === "major") return `${maj + 1}.0.0`;
  if (bump === "minor") return `${maj}.${min + 1}.0`;
  if (bump === "patch") return `${maj}.${min}.${pat + 1}`;
  throw new Error(`Unsupported bump mode "${mode}". Use major, minor, patch, auto, or X.Y.Z.`);
}

const mode = process.argv[2] ?? "patch";
let commitMessage = process.argv[3] ?? "";
if (mode === "auto" && !commitMessage) {
  try {
    commitMessage = execSync("git log -1 --pretty=%B", { cwd: ROOT, encoding: "utf8" });
  } catch {
    commitMessage = "fix: maintenance release";
  }
}

const rootPkg = readJson("package.json");
const currentVersion = rootPkg.version;
const nextVersion = computeNextVersion(currentVersion, mode, commitMessage);

// 1. Root package.json
rootPkg.version = nextVersion;
writeJson("package.json", rootPkg);

// 2. apps/web/package.json
const webPkg = readJson("apps/web/package.json");
webPkg.version = nextVersion;
writeJson("apps/web/package.json", webPkg);

// Their copies in the lockfile, which npm would otherwise rewrite at the next install
const npmLock = readJson("package-lock.json");
npmLock.version = nextVersion;
npmLock.packages[""].version = nextVersion;
npmLock.packages["apps/web"].version = nextVersion;
writeJson("package-lock.json", npmLock);

// 3. apps/desktop-tauri/tauri.conf.json
const tauriConf = readJson("apps/desktop-tauri/tauri.conf.json");
tauriConf.version = nextVersion;
writeJson("apps/desktop-tauri/tauri.conf.json", tauriConf);

// 4. Workspace Cargo.toml (inherited by every crate) and its lockfile entries
const cargoPath = path.join(ROOT, "Cargo.toml");
const cargoRaw = fs.readFileSync(cargoPath, "utf8");
const cargoNext = cargoRaw.replace(/^version\s*=\s*"[^"]+"/m, `version = "${nextVersion}"`);
fs.writeFileSync(cargoPath, cargoNext, "utf8");

const lockPath = path.join(ROOT, "Cargo.lock");
const lockNext = fs
  .readFileSync(lockPath, "utf8")
  .replace(/(name = "verso-[a-z]+"\nversion = ")[^"]+(")/g, `$1${nextVersion}$2`);
fs.writeFileSync(lockPath, lockNext, "utf8");

// 5. apps/desktop-macos/Resources/Info.plist
const plistPath = path.join(ROOT, "apps/desktop-macos/Resources/Info.plist");
let plistRaw = fs.readFileSync(plistPath, "utf8");
plistRaw = plistRaw.replace(
  /(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]+(<\/string>)/,
  `$1${nextVersion}$2`,
);
plistRaw = plistRaw.replace(
  /(<key>CFBundleVersion<\/key>\s*<string>)(\d+)(<\/string>)/,
  (_, prefix, num, suffix) => `${prefix}${Number.parseInt(num, 10) + 1}${suffix}`,
);
fs.writeFileSync(plistPath, plistRaw, "utf8");

console.log(`Bumped Verso version: ${currentVersion} -> ${nextVersion}`);
