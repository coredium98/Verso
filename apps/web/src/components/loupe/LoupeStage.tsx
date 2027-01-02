import type { ZoomPan } from "../../hooks/useZoomPan";
import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO } from "../../types/domain";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SfIcon } from "../SfIcons";

interface LoupeStageProps {
  photo: MediaMetadataDTO;
  zoomPan: ZoomPan;
  showFaces: boolean;
  t: TranslationCatalog;
  onPlayVideo: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
  /** Not given at the ends of the list. */
  onPrevious?: () => void;
  onNext?: () => void;
}

/** The photo, its faces, and the arrows to the next ones. */
export function LoupeStage({
  photo,
  zoomPan: { zoom, pan, handlers },
  showFaces,
  t,
  onPlayVideo,
  onContextMenu,
  onPrevious,
  onNext,
}: LoupeStageProps) {
  const arrow = (side: "prev" | "next", sign: string, label: string, go?: () => void) =>
    go && (
      <button
        type="button"
        className={`loupe-nav-btn is-${side}`}
        aria-label={label}
        onClick={(event) => {
          event.stopPropagation();
          go();
        }}
      >
        {sign}
      </button>
    );
  return (
    <div
      className={`loupe-stage ${zoom > 1 ? "is-zoomed" : ""}`}
      onContextMenu={onContextMenu}
      {...handlers}
    >
      {arrow("prev", "‹", t.previousPhotoAction, onPrevious)}
      <div
        className="loupe-canvas"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        <div className="loupe-image-frame">
          <img
            src={buildThumbUrl(photo.filePath, 1024, { mtime: photo.modifiedAtUnixMs })}
            alt={photo.filename}
            className="loupe-image"
            draggable={false}
          />
          {showFaces &&
            zoom === 1 &&
            photo.faceRegions?.map(({ id, name, x, y, width, height }) => (
              <div
                key={id}
                className="loupe-face-box"
                style={{
                  left: `${(x - width / 2) * 100}%`,
                  top: `${(y - height / 2) * 100}%`,
                  width: `${width * 100}%`,
                  height: `${height * 100}%`,
                }}
              >
                {name.trim() && <span className="loupe-face-tag">{name}</span>}
              </div>
            ))}
        </div>
      </div>
      {photo.mediaKind === "video" && (
        <button
          type="button"
          className="loupe-play-btn"
          aria-label={t.playVideoAction}
          title={t.playVideoAction}
          onClick={(event) => {
            event.stopPropagation();
            onPlayVideo();
          }}
        >
          <SfIcon name="play.fill" size={30} />
        </button>
      )}
      {arrow("next", "›", t.nextPhotoAction, onNext)}
    </div>
  );
}
