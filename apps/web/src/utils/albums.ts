import type { TranslationCatalog } from "../i18n/types";
import type { AlbumActionDTO, AlbumDTO, FolderRuleDTO, PhotoSourceDTO } from "../types/domain";

/** What a person can do with an album, in the sidebar. */
export function albumActions(t: TranslationCatalog): AlbumActionDTO[] {
  return [
    { id: "renameAlbum", title: t.albumRenameAction },
    { id: "removeAlbum", title: t.albumRemoveAction, isDestructive: true },
  ];
}

/** An album is listed like a watched folder, but its photos belong to other folders. */
export function albumSource(album: AlbumDTO): PhotoSourceDTO {
  return {
    id: album.id,
    folderName: album.name,
    targetMode: "directFolder",
    discoveredSubfolders: [],
  } satisfies Pick<FolderRuleDTO, keyof PhotoSourceDTO>;
}
