#!/usr/bin/env node
/**
 * Prints where a program crashed, from the reports that macOS writes. The output of `swift test`
 * only has the number of the signal.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MOST_FRAMES = 40;
const folder = path.join(os.homedir(), "Library/Logs/DiagnosticReports");
const reports = fs.existsSync(folder)
  ? fs.readdirSync(folder).filter((name) => name.endsWith(".ips"))
  : [];
if (reports.length === 0) console.log(`No crash report in ${folder}`);

for (const name of reports) {
  const text = fs.readFileSync(path.join(folder, name), "utf8");
  // The first line is a summary. The report comes after it.
  const report = JSON.parse(text.slice(text.indexOf("\n")));
  console.log(`\n${name}`, JSON.stringify(report.exception), JSON.stringify(report.termination));
  const thread = report.threads?.find(({ triggered }) => triggered);
  for (const frame of (thread?.frames ?? []).slice(0, MOST_FRAMES)) {
    const image = report.usedImages[frame.imageIndex]?.name ?? "?";
    const place = frame.sourceFile ? ` (${frame.sourceFile}:${frame.sourceLine})` : "";
    console.log(`  ${image}  ${frame.symbol ?? `+${frame.imageOffset}`}${place}`);
  }
}
