/** Builds and starts the real engine of Verso once for all the tests of the interface. */
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";

const root = path.resolve(import.meta.dirname, "../../..");

export default async function startEngine(project) {
  const build = ["build", "--quiet", "--locked", "-p", "verso-core", "--example", "test-engine"];
  execFileSync("cargo", build, { cwd: root, stdio: "inherit" });
  const name = process.platform === "win32" ? "test-engine.exe" : "test-engine";
  const program = path.join(root, "target", "debug", "examples", name);
  const engine = spawn(program, { cwd: root, stdio: ["pipe", "pipe", "inherit"] });
  const address = await new Promise((resolve, reject) => {
    engine.once("error", reject);
    engine.once("exit", (code) => reject(new Error(`The engine stopped: ${code}`)));
    createInterface({ input: engine.stdout }).once("line", resolve);
  });
  project.provide("engineAddress", address);
  return () => engine.stdin.end();
}
