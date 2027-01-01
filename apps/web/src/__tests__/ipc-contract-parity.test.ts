/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import schema from "../../../../shared/schema/commands.json";
import swiftSource from "../../../desktop-macos/Sources/VersoApp/BridgeRouter.swift?raw";
import swiftMetadataSource from "../../../desktop-macos/Sources/VersoMetadata/MediaMetadataInspector.swift?raw";
import rustMetadataSource from "../../../../crates/verso-core/src/metadata.rs?raw";
import domainSource from "../types/domain.ts?raw";
import rustAnalysisSource from "../../../../crates/verso-core/src/daemon/analysis.rs?raw";
import rustExportsSource from "../../../../crates/verso-core/src/daemon/exports.rs?raw";
import rustMediaSource from "../../../../crates/verso-core/src/daemon/media.rs?raw";
import rustSystemSource from "../../../../crates/verso-core/src/daemon/system.rs?raw";
import rustRulesSource from "../../../../crates/verso-core/src/rules/commands.rs?raw";
import rustLibSource from "../../../desktop-tauri/src/lib.rs?raw";
import tsSource from "../bridge/client.ts?raw";

function extractTypeScriptCommands(clientSource: string): string[] {
  const mapBlockMatch = clientSource.match(/export type BridgeCommandMap = \{([\s\S]*?)\n\};/);
  if (!mapBlockMatch?.[1]) {
    throw new Error("Could not locate BridgeCommandMap in client.ts");
  }
  const commands: string[] = [];
  for (const line of mapBlockMatch[1].split("\n")) {
    const m = line.match(/^\s{2}([a-zA-Z0-9_]+):\s*\{/);
    if (m?.[1]) {
      commands.push(m[1]);
    }
  }
  return commands.sort();
}

function extractSwiftCommands(source: string): string[] {
  const set = new Set<string>();
  for (const [label] of source.matchAll(/case (?:"[a-zA-Z0-9_]+"[,\s]*)+:/g)) {
    for (const m of label.matchAll(/"([a-zA-Z0-9_]+)"/g)) {
      if (m[1]) set.add(m[1]);
    }
  }
  return Array.from(set).sort();
}

function extractRustCommands(...sources: string[]): string[] {
  const combined = sources.join("\n");
  const set = new Set<string>();
  for (const line of combined.split("\n")) {
    if (line.includes("=>") || line.includes("|")) {
      for (const m of line.matchAll(/"([a-zA-Z][a-zA-Z0-9_]*)"/g)) {
        if (m[1]) set.add(m[1]);
      }
    }
  }
  for (const m of combined.matchAll(/command == "([a-zA-Z0-9_]+)"/g)) {
    if (m[1]) set.add(m[1]);
  }
  return Array.from(set).sort();
}

/** The names of the fields between the line that opens a type and the brace that closes it. */
function fieldsOf(source: string, opening: string, field: RegExp): string[] {
  const start = source.indexOf(opening);
  if (start < 0) throw new Error(`Could not find "${opening}"`);
  const body = source.slice(start, source.indexOf("\n}", start));
  const names = Array.from(body.matchAll(field), ([, name]) => name);
  return names
    .map((name) => name.replace(/_(.)/g, (_, letter: string) => letter.toUpperCase()))
    .sort();
}

describe("4-way IPC command contract parity (Schema <-> TypeScript <-> Swift <-> Rust)", () => {
  it("keeps commands.json, BridgeCommandMap, BridgeRouter.swift, and Tauri Rust host 100% aligned", () => {
    const schemaCommands = [...schema.commands].sort();
    const tsCommands = extractTypeScriptCommands(tsSource);
    const swiftCommands = extractSwiftCommands(swiftSource);
    const rustTokens = extractRustCommands(
      rustAnalysisSource,
      rustExportsSource,
      rustMediaSource,
      rustSystemSource,
      rustRulesSource,
      rustLibSource,
    );

    expect(schemaCommands.length).toBe(110);
    expect(tsCommands).toEqual(schemaCommands);
    expect(swiftCommands).toEqual(schemaCommands);

    const missingInRust = schemaCommands.filter((cmd) => !rustTokens.includes(cmd));
    expect(missingInRust).toEqual([]);

    expect(schema.events).toEqual([
      "snapshotUpdated",
      "mediaBatchUpdated",
      "menuAction",
      "windowActiveChanged",
      "dragHoverChanged",
      "voiceTranscriptUpdated",
      "aiIndexProgressUpdated",
    ]);
  });

  it("loses no change to a photo on the way: the three languages have the same fields", () => {
    const sent = fieldsOf(domainSource, "interface MediaMetadataPatchDTO {", /^ {2}(\w+)\??:/gm);
    expect(sent).toContain("dateText");
    expect(
      fieldsOf(swiftMetadataSource, "struct MediaMetadataPatch:", /^ {4}public var (\w+):/gm),
    ).toEqual(sent);
    expect(
      fieldsOf(rustMetadataSource, "struct MediaMetadataPatch {", /^ {4}pub (\w+):/gm),
    ).toEqual(sent);
  });
});
