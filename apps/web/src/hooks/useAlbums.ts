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
  /** False when it failed: the window already shows why. */
  const say = (next: AppSnapshot | null, message: string): boolean => {
    if (!next || next.lastError) return false;
    onStatusNotice(message);
    return true;
  };
  const added = (count: number, album: string) => fill(t.albumAddedNotice, { count, album });

  return {
    add: async (albumID: string, filePaths: string[]) => {
      const before = albums.find((album) => album.id === albumID);
      const next = await runCommand("addPhotosToAlbum", { albumID, filePaths });
      const after = next?.albums.find((album) => album.id === albumID);
      const count = (after?.photoCount ?? 0) - (before?.photoCount ?? 0);
      const name = before?.name ?? "";
      return say(
        next,
        count > 0 ? added(count, name) : fill(t.alreadyInAlbumNotice, { album: name }),
      );
    },
    create: async (name: string, filePaths: string[]) =>
      say(await runCommand("createAlbum", { name, filePaths }), added(filePaths.length, name)),
    saveSearch: async (name: string, search: AlbumSearchDTO) =>
      say(
        await runCommand("createAlbum", { name, search }),
        fill(t.smartAlbumCreatedNotice, { album: name }),
      ),
    /** The open smart album looks for something else from now on. */
    updateSearch: async (album: AlbumDTO, search: AlbumSearchDTO) =>
      say(
        await runCommand("changeAlbumSearch", { albumID: album.id, search }),
        fill(t.albumUpdatedNotice, { album: album.name }),
      ),
    remove: async (albumID: string, filePaths: string[]) => {
      const next = await runCommand("removePhotosFromAlbum", { albumID, filePaths });
      return say(next, fill(t.albumRemovedPhotosNotice, { count: filePaths.length }));
    },
  };
}
