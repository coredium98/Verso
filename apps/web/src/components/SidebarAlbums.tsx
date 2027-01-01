import { grouped } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { AlbumDTO } from "../types/domain";
import { SfIcon } from "./SfIcons";

interface SidebarAlbumsProps {
  albums: AlbumDTO[];
  selectedAlbumID: string | null;
  t: TranslationCatalog;
  onSelect: (albumID: string) => void;
  onContextMenu: (event: React.MouseEvent, album: AlbumDTO) => void;
}

/** The albums, below the watched folders. */
export function SidebarAlbums({
  albums,
  selectedAlbumID,
  t,
  onSelect,
  onContextMenu,
}: SidebarAlbumsProps) {
  if (albums.length === 0) return null;
  const openNext = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const current = albums.findIndex((album) => album.id === selectedAlbumID);
    const next = albums[current + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) onSelect(next.id);
  };
  return (
    <div className="sidebar-section">
      <div className="sidebar-section-header">
        <span className="sidebar-section-title">{t.albumsHeading}</span>
      </div>
      <div
        className="source-list"
        role="listbox"
        aria-label={t.albumsHeading}
        tabIndex={0}
        onKeyDown={openNext}
      >
        {albums.map((album) => (
          <div
            key={album.id}
            role="option"
            aria-selected={album.id === selectedAlbumID}
            className={`source-row ${album.id === selectedAlbumID ? "is-selected" : ""}`}
            onClick={() => onSelect(album.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onContextMenu(event, album);
            }}
          >
            <span className="source-row-leading">
              <span className="source-disclosure-spacer" />
              <span className="source-icon">
                <SfIcon name={album.search ? "magnifyingglass" : "photo.on.rectangle"} size={15} />
              </span>
              <span className="source-name">{album.name}</span>
            </span>
            {album.photoCount !== null && (
              <span className="source-count">{grouped(album.photoCount)}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
