#!/usr/bin/env node
/**
 * Starts the real Verso, as a person would after the installation, and checks that it reads a
 * photo with the files that came with it, without preparing anything to send. The tests of the code
 * cannot see a file that is missing from the installer.
 *
 * Usage: node scripts/check-installed-app.mjs <Verso.exe> [--describe]
 * With --describe, it also downloads the model that describes photos (3.4 GB), and uses it once.
 * It needs an account where Verso was never used: it writes its settings, then removes them.
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const PHOTO = path.resolve(import.meta.dirname, "../apps/desktop-tauri/tests/drawn-face.jpg");
const IDENTIFIER = "io.github.coredium98.Verso";
const RELEASES_PAGE = "https://github.com/coredium98/Verso/releases";
/** Where the check asks the window to click a link. For an administrator, `release.yml` also writes it
 * in the registry. */
const DEBUG_PORT = 9333;
const RULE = "check";
const LONGEST_WAIT_MS = 120_000;
const LONGEST_DOWNLOAD_MS = 600_000;
const EXPECTED = { model: "yunet-auraface-2", faces: 1, setting: "siglip2-base-int8-1" };
/** They must be the copies of Verso: a computer may have none, or older ones. */
const LIBRARIES = [
  "onnxruntime.dll",
  "msvcp140.dll",
  "msvcp140_1.dll",
  "vcruntime140.dll",
  "vcruntime140_1.dll",
];

const isWindows = process.platform === "win32";
const library = path.join(os.homedir(), "Library");
const settings = path.join(
  isWindows ? process.env.APPDATA : path.join(library, "Application Support"),
  IDENTIFIER,
);
const caches = path.join(
  isWindows ? process.env.LOCALAPPDATA : path.join(library, "Caches"),
  IDENTIFIER,
);
const indexFile = path.join(caches, "verso-index.sqlite");
/** ONNX Runtime makes this folder when its telemetry is on, even for one message. */
const telemetry = path.join(
  path.dirname(isWindows ? caches : settings),
  "Microsoft/DeveloperTools/.onnxruntime",
);
/** On the machines of GitHub, ONNX Runtime turns its telemetry off by itself: Verso must do it. */
const environment = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(CI|TF_BUILD|GITHUB_ACTIONS)$/i.test(name)),
  ),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${DEBUG_PORT}`,
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What Verso wrote about the photo, or nothing yet. */
function readIndex() {
  if (!fs.existsSync(indexFile)) return undefined;
  let index;
  try {
    index = new DatabaseSync(indexFile, { readOnly: true });
    const row = index
      .prepare(
        `SELECT photos.model, settings.model AS setting,
           (SELECT count(*) FROM faces WHERE photo_id = photos.id) AS faces
         FROM photos LEFT JOIN settings ON settings.photo_id = photos.id
         WHERE photos.model IS NOT NULL`,
      )
      .get();
    return row && { ...row };
  } catch (error) {
    // Verso may be making the file at this moment.
    return void (readIndex.lastError = error);
  } finally {
    index?.close();
  }
}

function lookAt(pid) {
  const script = `$p = Get-Process -Id ${pid}
    @{ title = $p.MainWindowTitle; files = @($p.Modules | ForEach-Object FileName) } | ConvertTo-Json`;
  return JSON.parse(execFileSync("pwsh", ["-NoProfile", "-Command", script], { encoding: "utf8" }));
}

/** The page of the window, or nothing while it opens: at first, it is empty and cannot reach Verso. */
async function findPage() {
  const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).catch(() => undefined);
  if (!response?.ok) return undefined;
  const page = (await response.json()).find(({ type }) => type === "page");
  const isReady = `document.readyState === "complete" && "__TAURI_INTERNALS__" in window`;
  return page && (await inWindow(page, isReady)) ? page : undefined;
}

/** Runs this in the window, and gives back what it answers. */
async function inWindow(page, expression) {
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const params = { expression, userGesture: true, awaitPromise: true, returnByValue: true };
  const answer = await new Promise((resolve, reject) => {
    socket.onerror = () => reject(new Error("The window does not answer"));
    socket.onopen = () =>
      socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params }));
    socket.onmessage = ({ data }) => resolve(JSON.parse(data));
  });
  socket.close();
  return answer.result?.result?.value;
}

/** Clicks a link to this page, as the button of a new version does. */
const clickLink = (url, page) =>
  inWindow(
    page,
    `(() => {
      const link = document.createElement("a");
      Object.assign(link, { href: ${JSON.stringify(url)}, target: "_blank", rel: "noreferrer" });
      document.body.append(link);
      link.click();
      link.remove();
    })()`,
  );

/** Sends a command as the interface does. */
async function ask(page, command, payload = {}) {
  const answer = await inWindow(
    page,
    `window.__TAURI_INTERNALS__.invoke("verso_ipc", ${JSON.stringify({ command, payload })})
      .then((data) => ({ data }), (error) => ({ error: String(error) }))`,
  );
  if (!answer) throw new Error(`${command} has no answer`);
  if (answer.error) throw new Error(answer.error);
  return answer.data;
}

/** The colour of the logo of the window, near its top: the print is lower. */
function readLogo(pid) {
  const script = `Add-Type -AssemblyName System.Drawing
    Add-Type -Namespace Check -Name User32 -MemberDefinition '[DllImport("user32.dll")]
      public static extern IntPtr SendMessageW(IntPtr window, uint message, IntPtr kind, IntPtr value);'
    $window = (Get-Process -Id ${pid}).MainWindowHandle
    $getIcon = 0x7F
    $icon = [Check.User32]::SendMessageW($window, $getIcon, [IntPtr]::Zero, [IntPtr]::Zero)
    $picture = [System.Drawing.Icon]::FromHandle($icon).ToBitmap()
    $color = $picture.GetPixel([int]($picture.Width / 2), [int]($picture.Height * 0.1))
    @{ red = $color.R; green = $color.G; blue = $color.B } | ConvertTo-Json`;
  return JSON.parse(execFileSync("pwsh", ["-NoProfile", "-Command", script], { encoding: "utf8" }));
}

/** Changes the colour of Verso, and waits for the logo of the window. */
async function chooseColor(page, accentColor, isShown, isRunning) {
  await ask(page, "setPreferences", { accentColor });
  const read = () => [readLogo(verso.pid)].find(isShown);
  return JSON.stringify(await waitFor(`the ${accentColor} logo`, read, isRunning, 20_000));
}

/** Starts to listen, then stops. Without a microphone, only its absence may be the problem. */
async function startStory(page) {
  try {
    await ask(page, "startStory", { filePath: null, names: [] });
    await ask(page, "finishStory");
    return "micro";
  } catch (error) {
    return error.message;
  }
}

/** Downloads the model, then asks for a sentence with words that have accents. */
async function describePhoto(page, isRunning) {
  await ask(page, "downloadDescriber");
  const isReady = async () => {
    const { isInstalled, isDownloading, problem } = await ask(page, "getDescriberStatus");
    if (!isInstalled && !isDownloading) throw new Error(`The download stopped: ${problem}`);
    return isInstalled;
  };
  await waitFor("the model that describes photos", isReady, isRunning, LONGEST_DOWNLOAD_MS);
  // Verso gave the photo its own name since it arrived.
  const [{ filePath }] = await ask(page, "listFolderMedia", { ruleID: RULE });
  const start = Date.now();
  const details = { filePath, people: ["Zoé"], place: "Trois-Rivières", caption: "" };
  const { caption } = await ask(page, "describePhoto", details);
  if (!caption) throw new Error("The model proposed nothing");
  return `${path.basename(filePath)}: ${caption} (${Math.round((Date.now() - start) / 1000)} s)`;
}

/** The browsers that were started with this address. */
function browsersAt(url) {
  const script = `Get-CimInstance Win32_Process | Where-Object {
    $_.Name -match "edge|chrome|firefox" -and $_.CommandLine -like "*${url}*"
  } | ForEach-Object Name`;
  return execFileSync("pwsh", ["-NoProfile", "-Command", script], { encoding: "utf8" }).trim();
}

async function waitFor(what, read, isRunning, longest = LONGEST_WAIT_MS) {
  const end = Date.now() + longest;
  while (Date.now() < end) {
    if (!isRunning()) throw new Error(`Verso stopped while waiting for ${what}`);
    const found = await read();
    if (found) return found;
    await pause(500);
  }
  throw new Error(`Nothing after ${longest / 1000} s: ${what} ${readIndex.lastError ?? ""}`);
}

const program = path.resolve(process.argv[2]);
// The window may leave its own cache, which holds nothing of the person.
for (const used of [settings, indexFile, telemetry]) {
  if (fs.existsSync(used)) throw new Error(`This account was already used: ${used}`);
}
const temporary = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "verso-check-")));
const album = path.join(temporary, "Album");
fs.mkdirSync(path.join(album, "Family"), { recursive: true });
fs.copyFileSync(PHOTO, path.join(album, "Family", "photo.jpg"));
fs.mkdirSync(settings, { recursive: true });
fs.writeFileSync(
  path.join(settings, "state-v1.json"),
  JSON.stringify({
    preferences: { checksForUpdates: false },
    rules: [{ id: RULE, folderPath: album }],
  }),
);

const verso = spawn(program, {
  cwd: temporary,
  env: environment,
  stdio: ["ignore", "inherit", "inherit"],
});
const stopped = new Promise((resolve) => verso.once("exit", resolve));
let failure;
verso.once("error", (error) => (failure = error));
try {
  const isRunning = () => !failure && verso.exitCode === null;
  const found = await waitFor("the analysis of the photo", readIndex, isRunning);
  console.log("Verso read the photo:", found);
  for (const [name, expected] of Object.entries(EXPECTED)) {
    if (found[name] !== expected) throw new Error(`${name}: ${found[name]}, not ${expected}`);
  }
  if (fs.existsSync(telemetry)) throw new Error(`The telemetry is on: ${telemetry}`);
  console.log("ONNX Runtime prepared nothing to send.");
  if (isWindows) {
    const { title } = await waitFor(
      "the window",
      () => [lookAt(verso.pid)].find((seen) => seen.title),
      isRunning,
    );
    console.log("Its window is open:", title);
    const { files } = lookAt(verso.pid);
    const own = path.join(path.dirname(program), "local-models").toLowerCase();
    for (const name of LIBRARIES) {
      const file = path.join(own, name);
      if (!files.some((loaded) => loaded.toLowerCase() === file)) {
        const others = files.filter((loaded) => path.win32.basename(loaded).toLowerCase() === name);
        throw new Error(`${name} was not loaded from ${own}: ${others.join(", ") || "absent"}`);
      }
    }
    console.log("Its libraries are its own copies:", LIBRARIES.join(", "));
    const page = await waitFor("the page of the window", findPage, isRunning);
    const blue = await chooseColor(page, "blue", ({ red, blue }) => blue > red + 50, isRunning);
    const rose = await chooseColor(page, "system", ({ red, blue }) => red > blue + 50, isRunning);
    console.log("The logo of the window follows the color:", blue, rose);
    const story = await startStory(page);
    if (!/micro/i.test(story)) throw new Error(`The dictation does not start: ${story}`);
    console.log("The dictation has its models:", story);
    const describer = path.join(path.dirname(program), "describer", "llama-mtmd-cli.exe");
    execFileSync(describer, ["--version"], { stdio: "ignore" });
    const { isAvailable } = await ask(page, "getDescriberStatus");
    if (!isAvailable) throw new Error("Verso does not find the program that describes photos");
    console.log("The program that describes photos starts.");
    if (process.argv.includes("--describe")) {
      console.log("It described the photo:", await describePhoto(page, isRunning));
    }
    await clickLink(RELEASES_PAGE, page);
    const browser = await waitFor("the browser", () => browsersAt(RELEASES_PAGE), isRunning);
    console.log("A link to a new version opens the browser:", browser.split(/\s+/)[0]);
  }
} finally {
  if (failure) console.error(failure);
  // On Windows, the window belongs to other programs that Verso started.
  if (isWindows && verso.exitCode === null) {
    execFileSync("taskkill", ["/PID", String(verso.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    verso.kill();
  }
  await Promise.race([stopped, pause(10_000)]);
  const options = { recursive: true, force: true, maxRetries: 10, retryDelay: 500 };
  for (const folder of [temporary, settings, caches]) fs.rmSync(folder, options);
}
