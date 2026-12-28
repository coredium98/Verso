import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { AlbumDTO, AlbumSearchDTO, AppSnapshot } from "../types/domain";
import type { RunCommand } from "./usePhotoFiles";

interface AlbumsOptions {
  albums: AlbumDTO[];
  t: TranslationCatalog;
  runCommand: RunCommand;
  onStatusNotice: (message: string) => void;
}

/** Puts photos in albums. The files do not move. */
export function useAlbums({ albums, t, runCommand, onStatusNotice }: AlbumsOptions) {
  const say = (next: AppSnapshot | null, message: string) => {
    if (next && !next.lastError) onStatusNotice(message);
  };
  const added = (count: number, album: string) => fill(t.albumAddedNotice, { count, album });

  return {
    add: async (albumID: string, filePaths: string[]) => {
      const name = albums.find((album) => album.id === albumID)?.name ?? "";
      const next = await runCommand("addPhotosToAlbum", { albumID, filePaths });
      say(next, added(filePaths.length, name));
    },
    create: async (name: string, filePaths: string[]) =>
      say(await runCommand("createAlbum", { name, filePaths }), added(filePaths.length, name)),
    saveSearch: async (name: string, search: AlbumSearchDTO) =>
      say(
        await runCommand("createAlbum", { name, search }),
        fill(t.smartAlbumCreatedNotice, { album: name }),
      ),
    remove: async (albumID: string, filePaths: string[]) => {
      const next = await runCommand("removePhotosFromAlbum", { albumID, filePaths });
      say(next, fill(t.albumRemovedPhotosNotice, { count: filePaths.length }));
    },
  };
}
