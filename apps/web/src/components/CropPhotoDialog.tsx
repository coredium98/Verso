import { useRef, useState, type CSSProperties } from "react";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n/types";
import type { CropAreaDTO, CropDragDTO, MediaMetadataDTO, UILanguage } from "../types/domain";
import { useCropFrame } from "../hooks/useCropFrame";
import { errorMessage } from "../utils/errors";
import { formatNumber } from "../utils/format";
import { buildThumbUrl } from "../utils/thumbUrl";
import { Dialog } from "./Dialog";
import { Segmented } from "./Segmented";
import { SfIcon } from "./SfIcons";

/** The usual proportions of prints and screens, with the long side first. */
const PROPORTIONS = { square: 1, "4:3": 4 / 3, "3:2": 3 / 2, "16:9": 16 / 9 };
type Proportion = "free" | "original" | keyof typeof PROPORTIONS;

/** Further than this, a person turns the photo by a quarter first. */
const LARGEST_ANGLE = 45;

type CropHandle = Pick<CropDragDTO, "across" | "down">;
const MIDDLE: CropHandle = { across: 0, down: 0 };
const HANDLES: Array<{ handle: CropHandle; name: string }> = [
  { handle: { across: -1, down: -1 }, name: "nw" },
  { handle: { across: 0, down: -1 }, name: "n" },
  { handle: { across: 1, down: -1 }, name: "ne" },
  { handle: { across: 1, down: 0 }, name: "e" },
  { handle: { across: 1, down: 1 }, name: "se" },
  { handle: { across: 0, down: 1 }, name: "s" },
  { handle: { across: -1, down: 1 }, name: "sw" },
  { handle: { across: -1, down: 0 }, name: "w" },
];

const ARROWS: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
const KEY_STEP = 0.01;

interface GripProps {
  className: string;
  label: string;
  handle: CropHandle;
  frame: CropAreaDTO;
  /** Without `from`, the frame moves from where it is. */
  onDrag: (drag: CropDragDTO, from?: CropAreaDTO) => void;
}

/** A part of the frame that follows the mouse, a finger or the arrow keys. */
function Grip({ className, label, handle, frame, onDrag }: GripProps) {
  const startRef = useRef<{ frame: CropAreaDTO; x: number; y: number } | null>(null);
  const stop = () => {
    startRef.current = null;
  };
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        startRef.current = { frame, x: event.clientX, y: event.clientY };
      }}
      onPointerMove={({ currentTarget, clientX, clientY }) => {
        const start = startRef.current;
        const photo = currentTarget.closest(".crop-photo")?.getBoundingClientRect();
        if (!start || !photo?.width || !photo.height) return;
        const x = (clientX - start.x) / photo.width;
        const y = (clientY - start.y) / photo.height;
        onDrag({ ...handle, x, y }, start.frame);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        const arrow = ARROWS[event.key];
        if (!arrow) return;
        event.preventDefault();
        onDrag({ ...handle, x: arrow.x * KEY_STEP, y: arrow.y * KEY_STEP });
      }}
    />
  );
}

interface CropPhotoDialogProps {
  photo: MediaMetadataDTO;
  language: UILanguage;
  t: TranslationCatalog;
  onClose: () => void;
  onSavedCopy: (outputPath: string) => void;
  onError: (message: string) => void;
}

/** Chooses what to keep of a photo and turns it a little. The result is always a copy. */
export function CropPhotoDialog({
  photo,
  language,
  t,
  onClose,
  onSavedCopy,
  onError,
}: CropPhotoDialogProps) {
  const [photoRatio, setPhotoRatio] = useState(
    photo.pixelWidth && photo.pixelHeight ? photo.pixelWidth / photo.pixelHeight : 1,
  );
  const [degrees, setDegrees] = useState(0);
  const [proportion, setProportion] = useState<Proportion>("free");
  /** `null` follows the photo. */
  const [chosenPortrait, setChosenPortrait] = useState<boolean | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isPortrait = chosenPortrait ?? photoRatio < 1;

  const ratioOf = (name: Proportion, portrait: boolean) => {
    if (name === "free") return null;
    const long = name === "original" ? Math.max(photoRatio, 1 / photoRatio) : PROPORTIONS[name];
    return portrait ? 1 / long : long;
  };
  const view = { photoRatio, degrees, ratio: ratioOf(proportion, isPortrait) };
  const { frame, isMoving, change } = useCropFrame(onError);

  const chooseProportion = (name: Proportion, portrait: boolean) => {
    setProportion(name);
    // A free frame starts from the one that is shown.
    change({ ...view, ratio: ratioOf(name, portrait) }, name === "free" ? "shown" : "largest");
  };
  const turnFrame = () => {
    setChosenPortrait(!isPortrait);
    chooseProportion(proportion, !isPortrait);
  };
  const reset = () => {
    setDegrees(0);
    setProportion("free");
    setChosenPortrait(null);
    change({ photoRatio, degrees: 0, ratio: null }, "largest");
  };
  const turnPhoto = (next: number) => {
    setDegrees(next);
    change({ ...view, degrees: next }, "chosen");
  };

  const drag = (drag: CropDragDTO, from?: CropAreaDTO) =>
    change({ ...view, drag }, from ?? "shown");

  const isWhole = degrees === 0 && frame.width === 1 && frame.height === 1;
  const save = async () => {
    setIsSaving(true);
    try {
      const { outputPath } = await versoBridge.invoke("saveCroppedCopy", {
        filePath: photo.filePath,
        degrees,
        area: frame,
      });
      onSavedCopy(outputPath);
      onClose();
    } catch (error: unknown) {
      onError(errorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleNames: Record<string, string> = {
    n: t.cropTopEdge,
    s: t.cropBottomEdge,
    w: t.cropLeftEdge,
    e: t.cropRightEdge,
    nw: t.cropTopLeftCorner,
    ne: t.cropTopRightCorner,
    sw: t.cropBottomLeftCorner,
    se: t.cropBottomRightCorner,
  };
  const percent = (share: number) => `${share * 100}%`;
  const angle = `${formatNumber(degrees, language, 1)}°`;

  return (
    <Dialog
      title={t.cropTitle}
      className="modal-sheet restore-modal"
      testID="crop-dialog"
      busy={isSaving}
      onClose={onClose}
    >
      <div className="settings-modal-header">
        <div className="settings-modal-title-row">
          <SfIcon name="crop" size={18} />
          <h2>{t.cropTitle}</h2>
        </div>
      </div>

      <div className="restore-modal-body">
        <span className="meta-muted">{t.cropNote}</span>
        <div className="crop-stage">
          <div className="crop-photo" style={{ "--photo-ratio": photoRatio } as CSSProperties}>
            <img
              src={buildThumbUrl(photo.filePath, 1024, { mtime: photo.modifiedAtUnixMs })}
              alt={photo.filename}
              draggable={false}
              style={{ transform: `rotate(${degrees}deg)` }}
              onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
                if (!naturalWidth || !naturalHeight) return;
                const next = naturalWidth / naturalHeight;
                setPhotoRatio(next);
                change({ ...view, photoRatio: next }, "chosen");
              }}
            />
            <div
              className="crop-frame"
              data-testid="crop-frame"
              style={{
                left: percent(frame.x),
                top: percent(frame.y),
                width: percent(frame.width),
                height: percent(frame.height),
              }}
            >
              <Grip
                className="crop-frame-middle"
                label={t.cropMoveFrame}
                handle={MIDDLE}
                frame={frame}
                onDrag={drag}
              />
              {HANDLES.map(({ handle, name }) => (
                <Grip
                  key={name}
                  className={`crop-handle is-${name}`}
                  label={handleNames[name]}
                  handle={handle}
                  frame={frame}
                  onDrag={drag}
                />
              ))}
            </div>
          </div>
        </div>

        <label className="crop-angle">
          <span>{t.cropAngle}</span>
          <input
            type="range"
            min={-LARGEST_ANGLE}
            max={LARGEST_ANGLE}
            step={0.1}
            value={degrees}
            aria-valuetext={angle}
            onChange={(event) => turnPhoto(Number(event.target.value))}
          />
          <output>{angle}</output>
        </label>

        <div className="crop-proportions">
          <Segmented
            label={t.cropProportions}
            value={proportion}
            options={[
              { value: "free", label: t.cropFree },
              { value: "original", label: t.cropOriginal },
              { value: "square", label: t.cropSquare },
              { value: "4:3", label: "4:3" },
              { value: "3:2", label: "3:2" },
              { value: "16:9", label: "16:9" },
            ]}
            onChange={(name) => chooseProportion(name, isPortrait)}
          />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={proportion === "free" || proportion === "square"}
            onClick={turnFrame}
          >
            {isPortrait ? t.cropMakeLandscape : t.cropMakePortrait}
          </button>
        </div>
      </div>

      <div className="dialog-footer">
        <button
          type="button"
          className="btn btn-secondary crop-reset"
          disabled={isSaving || (isWhole && proportion === "free")}
          onClick={reset}
        >
          {t.cropReset}
        </button>
        <button type="button" className="btn btn-secondary" disabled={isSaving} onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={isSaving || isMoving || isWhole}
          onClick={() => void save()}
        >
          {isSaving ? t.restoreSavingLabel : t.cropSave}
        </button>
      </div>
    </Dialog>
  );
}
