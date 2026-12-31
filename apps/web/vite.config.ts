import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const rootPkg = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, "../../package.json"), "utf8"),
) as { version: string };

export default defineConfig({
  base: "./",
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(rootPkg.version),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // The web views of macOS and of Windows. Edge 111 is the first with `color-mix`.
    target: ["safari17", "edge111"],
  },
  test: {
    environment: "jsdom",
    globals: false,
    // The tests ask the real engine, never a stand-in.
    globalSetup: "./test/start-engine.mjs",
    setupFiles: "./test/setup.ts",
    testTimeout: 20_000,
    // Otherwise, a style read as a text by `contrast.test.ts` is empty.
    css: { include: [/\.css\?raw$/] },
  },
});
