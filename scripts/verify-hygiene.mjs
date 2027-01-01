#!/usr/bin/env node
/**
 * Repository hygiene & Zero-Mock enforcement script for Verso.
 *
 * Mechanically forbids test mocks, spies, stubs, route interceptors, fake drivers,
 * committed `.DS_Store` files, committed AI models, and SemVer version drift across all 5 package manifests.
 * In the Mac app, it also forbids web pages and icons that are not symbols of Apple.
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".cache",
  "dist",
  "dist.noindex",
  ".build",
  ".swiftpm",
  "target",
  "playwright-report",
  "test-results",
]);

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".mjs", ".swift", ".rs"]);

const FORBIDDEN_MOCK_PATTERNS = [
  { pattern: /\bvi\.(mock|fn|spyOn|stubGlobal|hoisted)\s*\(/, label: "Vitest mock/spy API" },
  { pattern: /\bjest\.(mock|fn|spyOn)\s*\(/, label: "Jest mock/spy API" },
  { pattern: /\b(page|context)\.route\s*\(/, label: "Playwright network route interceptor" },
  { pattern: /\broute\.fulfill\s*\(/, label: "Playwright mocked route fulfillment" },
  { pattern: /\bfakeTransport\b/, label: "Fake IPC transport stub" },
  { pattern: /\bmockState\b/, label: "Mock state container" },
  { pattern: /from\s+["'](msw|nock|sinon)["']/, label: "Mocking library import" },
];

/**
 * The tests of the interface reach the real engine through this file only. A test that gives its own
 * `verso` handler answers in place of the app.
 */
const REAL_ENGINE = path.join("apps", "web", "src", "__tests__", "archive.ts");
const STAND_IN_ENGINE = /\bpostMessage\s*[:(]|__TAURI_INTERNALS__\s*=|\bmessageHandlers\s*:/;

/** The Mac app has no web page (docs/adr/0004-native-mac-interface.md), and its bundle no web file. */
const MAC_SOURCES = path.join("apps", "desktop-macos", "Sources");
const MAC_TESTS = path.join("apps", "desktop-macos", "Tests");
const MAC_BUNDLE = path.join("scripts", "bundle-app.sh");
const WEB_PAGE = /\bimport\s+(\w+\s+)?(WebKit|JavaScriptCore)\b|\bWK[A-Z]\w+|\bWebPage\b/;

/** Every icon of the Mac app is a symbol of Apple, named in this file only. */
const MAC_SYMBOLS = path.join(MAC_SOURCES, "VersoApp", "Symbol.swift");
const OTHER_ICON =
  /\bsystem(SymbolName|Name|Image)\s*:|\bNSImage\(\s*(named|resource|contentsOf\w*|byReferencing\w*|size|data)\s*:|\b(NS)?Image\(\s*(\.|")|\bImage\(\s*decorative\s*:/;

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

const violations = [];
const allFiles = walk(ROOT);

for (const file of allFiles) {
  const rel = path.relative(ROOT, file);
  const base = path.basename(file);

  if (base === ".DS_Store") {
    violations.push(`${rel}: forbidden .DS_Store artifact in repository`);
    continue;
  }

  if (/\.(onnx|mlmodel|mlpackage|safetensors|pt|pth)$/.test(base)) {
    violations.push(`${rel}: AI models are fetched by a script, never committed`);
    continue;
  }

  if (rel === path.join("scripts", "verify-hygiene.mjs")) continue;

  // The person may add this model on their own computer, but its license is not clear enough for
  // Verso to share it. Nothing that builds or releases the app may name it.
  if (
    /^(scripts|\.github|third-party)\b|tauri[^/\\]*\.json$/.test(rel) &&
    /arcfaceresnet100/i.test(fs.readFileSync(file, "utf8"))
  ) {
    violations.push(`${rel}: this model must not be shared or downloaded by Verso`);
  }

  const ext = path.extname(file);
  if (!CODE_EXTS.has(ext)) continue;

  const content = fs.readFileSync(file, "utf8");
  const lines = content.split("\n");
  const isTest = rel.startsWith(MAC_TESTS + path.sep);
  if (isTest || rel.startsWith(MAC_SOURCES + path.sep)) {
    const code = lines.map((line) => line.replace(/^\s*\/\/.*|\s\/\/ .*/, ""));
    code.forEach((line, idx) => {
      if (WEB_PAGE.test(line)) {
        violations.push(`${rel}:${idx + 1}: a web page in the Mac app; use AppKit or SwiftUI`);
      }
      if (!isTest && rel !== MAC_SYMBOLS && OTHER_ICON.test(line)) {
        violations.push(`${rel}:${idx + 1}: an icon outside Symbol.swift; use a symbol of Apple`);
      }
    });
  }
  if (rel.includes(`${path.sep}__tests__${path.sep}`) && rel !== REAL_ENGINE) {
    lines.forEach((line, idx) => {
      if (STAND_IN_ENGINE.test(line)) {
        violations.push(`${rel}:${idx + 1}: a stand-in for the engine; open an archive instead`);
      }
    });
  }
  lines.forEach((line, idx) => {
    for (const rule of FORBIDDEN_MOCK_PATTERNS) {
      if (rule.pattern.test(line)) {
        violations.push(
          `${rel}:${idx + 1}: forbidden mock construct (${rule.label}); test against real execution only`,
        );
      }
    }
  });
}

// Verify SemVer lockstep across package.json, apps/web/package.json, tauri.conf.json, workspace Cargo.toml, Info.plist
const rootVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const webVersion = JSON.parse(
  fs.readFileSync(path.join(ROOT, "apps/web/package.json"), "utf8"),
).version;
const tauriVersion = JSON.parse(
  fs.readFileSync(path.join(ROOT, "apps/desktop-tauri/tauri.conf.json"), "utf8"),
).version;
const cargoRaw = fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8");
const cargoVersion = /^version\s*=\s*"([^"]+)"/m.exec(cargoRaw)?.[1] ?? "";
const plistRaw = fs.readFileSync(
  path.join(ROOT, "apps/desktop-macos/Resources/Info.plist"),
  "utf8",
);
const plistVersion =
  /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plistRaw)?.[1] ?? "";

for (const [label, ver] of [
  ["apps/web/package.json", webVersion],
  ["apps/desktop-tauri/tauri.conf.json", tauriVersion],
  ["Cargo.toml", cargoVersion],
  ["apps/desktop-macos/Resources/Info.plist", plistVersion],
]) {
  if (ver !== rootVersion) {
    violations.push(`${label}: version "${ver}" drifts from root package.json "${rootVersion}"`);
  }
}

if (/apps\/web|npm/.test(fs.readFileSync(path.join(ROOT, MAC_BUNDLE), "utf8"))) {
  violations.push(`${MAC_BUNDLE}: the Mac app must not contain the web interface`);
}

if (violations.length > 0) {
  console.error("Verso hygiene & zero-mock check failed:");
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(
  `Verified ${allFiles.length} files: 0 mocks, 0 .DS_Store files, and SemVer v${rootVersion} synchronized across all 5 manifests.`,
);
console.log("Mac app: no web page, and every icon is a symbol of Apple.");
