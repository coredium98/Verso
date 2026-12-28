import type { TranslationCatalog } from "../i18n/types";
import type {
  AlbumActionDTO,
  AlbumDTO,
  FolderRuleDTO,
  PhotoSourceDTO,
  SidebarFolderDTO,
} from "../types/domain";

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

export function sidebarAlbums(albums: AlbumDTO[], t: TranslationCatalog): SidebarFolderDTO[] {
  return albums.map((album) => ({
    id: album.id,
    ruleID: album.id,
    relativePath: null,
    name: album.name,
    detail: album.photoCount === null ? "" : String(album.photoCount),
    isPaused: false,
    isSmart: album.search !== null,
    actions: albumActions(t),
    children: [],
  }));
}
