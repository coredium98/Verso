import { inject } from "vitest";
import type { BridgeCommandMap, BridgeCommandName } from "../bridge/client";
import type { MediaMetadataDTO, MediaMetadataPatchDTO } from "../types/domain";

declare module "vitest" {
  interface ProvidedContext {
    engineAddress: string;
  }
}

async function ask<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`http://${inject("engineAddress")}/${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`The engine answered ${response.status}`);
  const answer = (await response.json()) as { ok: boolean; data: T; error?: string };
  if (!answer.ok) throw new Error(answer.error);
  return answer.data;
}

interface PhotoScan {
  dhash: number;
  rotationDeg: number;
  ocrDateIso: string;
  ocrDateRaw: string;
  ocrText: string;
  sceneTags: string[];
  sharpness: number;
  colorCast: string;
  /** What tells two pictures of the same event from the others. */
  featurePrint: number[];
}

/** The middle of a face and its size, from 0 to 1, and what tells it from the others. */
interface Face {
  x: number;
  y: number;
  width: number;
  height: number;
  embedding: number[];
}

const base64Of = (numbers: number[]) =>
  btoa(String.fromCharCode(...new Uint8Array(new Float32Array(numbers).buffer)));

export type Archive = Awaited<ReturnType<typeof openArchive>>;

/**
 * Opens a watched folder with these files, on the disk, in the real engine of Verso. The interface
 * then reaches it as in the Windows app. `close` removes the files.
 */
export async function openArchive(files: string[], targetMode = "subfolders") {
  const { id, root, ruleID } = await ask<{ id: string; root: string; ruleID: string }>("open", {
    files,
    targetMode,
  });
  const call = <K extends BridgeCommandName>(
    command: K,
    payload: BridgeCommandMap[K]["payload"],
  ): Promise<BridgeCommandMap[K]["result"]> => ask(`call/${id}`, { command, payload });

  // The person already knows Verso. A new one is in `introduction.test.tsx`.
  await call("introductionSeen", {});

  let isOpen = true;
  /** The commands that the interface sent, in their order. */
  const asked: string[] = [];
  const delays = new Map<string, Promise<void>>();
  window.__TAURI_INTERNALS__ = {
    invoke: async (_, args) => {
      asked.push(String(args?.command));
      try {
        const answer = await ask(`call/${id}`, args);
        await delays.get(String(args?.command));
        return answer;
      } catch (error) {
        // A closed window never hears the end of what it asked.
        return isOpen ? Promise.reject(error) : new Promise(() => {});
      }
    },
  };
  /** Every photo as it is on the disk now. */
  const photos = () => call("listFolderMedia", { ruleID });
  /** `1978/a.jpg`, on every system. */
  // The core of the Mac writes the accents apart.
  const nameOf = (photo: MediaMetadataDTO) =>
    [photo.relativeFolder, photo.filename].filter(Boolean).join("/").normalize("NFC");
  const photo = async (file: string) => {
    const found = (await photos()).find((item) => nameOf(item) === file);
    if (!found) throw new Error(`No photo named ${file}`);
    return found;
  };
  const isProtected: string[] = [];
  const listen = async () => {
    let known = 0;
    while (isOpen) {
      type News = Array<{ function: "__VERSO_PUSH_MEDIA_BATCH__"; value: never }>;
      const news = await ask<News | null>(`news/${id}`, { known });
      if (!news || !isOpen) return;
      known += news.length;
      for (const { function: name, value } of news) window[name]?.(value);
    }
  };
  const listening = listen();

  return {
    root,
    ruleID,
    asked,
    /** The answers of the engine to this command reach the interface later, as on a slow computer. */
    delay: (command: BridgeCommandName, until: Promise<void>) => void delays.set(command, until),
    call,
    photo,
    names: async () => (await photos()).map(nameOf),
    pathsOf: async (files: string[]) =>
      (await Promise.all(files.map(photo))).map((item) => item.filePath),
    /** Writes in the photo itself, before the test. */
    async write(file: string, patch: MediaMetadataPatchDTO) {
      const { filePath } = await photo(file);
      const { firstError } = await call("applyMetadataBatch", { filePaths: [filePath], patch });
      if (firstError) throw new Error(firstError);
    },
    /**
     * Puts in the index what the analysis of the system reads in a picture, such as its printed text.
     * Not every computer reads the same thing, so a test gives it. The engine draws all the rest.
     */
    async saveAnalysis(file: string, scan: Partial<PhotoScan>, faces: Face[] = []) {
      const { filePath, fileSizeBytes, modifiedAtUnixMs } = await photo(file);
      const { activeFaceModel } = await call("getAIIndexStats", {});
      await ask(`saveAnalysis/${id}`, {
        model: activeFaceModel,
        analysis: {
          photo: { path: filePath, fileSize: fileSizeBytes, modifiedMs: modifiedAtUnixMs },
          scan: {
            rotationDeg: 0,
            sceneTags: [],
            ...scan,
            featurePrint: base64Of(scan.featurePrint ?? []),
          },
          faces: faces.map((face) => ({ ...face, embedding: base64Of(face.embedding) })),
        },
      });
    },
    async protectFile(file: string) {
      isProtected.push(file);
      await ask(`protectFile/${id}`, { file });
    },
    /** A command of the app around the engine, which the interface cannot send. */
    host: (command: string, payload: unknown) => ask<unknown>(`host/${id}`, { command, payload }),
    addFile: (file: string) => ask(`addFile/${id}`, { file }),
    /** A file that is not a photo, such as a list of contacts. Answers its path. */
    writeText: (file: string, text: string) => ask<string>(`writeText/${id}`, { file, text }),
    removeFile: (file: string) => ask(`removeFile/${id}`, { file }),
    /** What the app does when the disk changed: the engine looks, then the window is told. */
    async lookAgain() {
      await ask(`host/${id}`, { command: "lookAgain", payload: null });
      const snapshot = await call("getSnapshot", {});
      window.__VERSO_PUSH_SNAPSHOT__?.(snapshot);
      return snapshot;
    },
    async close() {
      if (!isOpen) return;
      isOpen = false;
      await ask(`close/${id}`, { protected: isProtected });
      await listening;
    },
  };
}
