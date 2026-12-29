/** A part of a photo, from 0 to 1, in the rectangle that the photo fills before it turns. */
export interface CropFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A side or a corner of the frame: -1 for left or top, 1 for right or bottom. The middle moves it. */
export interface CropHandle {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

export interface CropView {
  /** Width divided by height, of the whole photo. */
  photoRatio: number;
  degrees: number;
}

export const WHOLE_PHOTO: CropFrame = { x: 0, y: 0, width: 1, height: 1 };
export const LARGEST_ANGLE = 45;
const SMALLEST_SIDE = 0.05;
const ROUNDING = 1e-9;
const NARROWING_STEPS = 24;

/** Whether the frame only shows the photo, without the empty corners left by turning it. */
export function isInsidePhoto(frame: CropFrame, { photoRatio, degrees }: CropView): boolean {
  const { x, y, width, height } = frame;
  if (x < -ROUNDING || y < -ROUNDING) return false;
  if (x + width > 1 + ROUNDING || y + height > 1 + ROUNDING) return false;
  const angle = (degrees * Math.PI) / 180;
  const [sine, cosine] = [Math.sin(angle), Math.cos(angle)];
  return [x, x + width].every((cornerX) =>
    [y, y + height].every((cornerY) => {
      const [across, down] = [(cornerX - 0.5) * photoRatio, cornerY - 0.5];
      return (
        Math.abs(across * cosine + down * sine) <= photoRatio / 2 + ROUNDING &&
        Math.abs(down * cosine - across * sine) <= 0.5 + ROUNDING
      );
    }),
  );
}

/** Goes from a frame inside the photo towards another one, as far as the photo allows. */
function towards(from: CropFrame, to: CropFrame, view: CropView): CropFrame {
  if (isInsidePhoto(to, view)) return to;
  const at = (share: number): CropFrame => ({
    x: from.x + (to.x - from.x) * share,
    y: from.y + (to.y - from.y) * share,
    width: from.width + (to.width - from.width) * share,
    height: from.height + (to.height - from.height) * share,
  });
  let [inside, outside] = [0, 1];
  for (let step = 0; step < NARROWING_STEPS; step += 1) {
    const middle = (inside + outside) / 2;
    if (isInsidePhoto(at(middle), view)) inside = middle;
    else outside = middle;
  }
  return at(inside);
}

/** The frame that the person chose, made smaller only when the photo turned under it. */
export function fittedFrame(chosen: CropFrame, view: CropView): CropFrame {
  return towards({ x: 0.5, y: 0.5, width: 0, height: 0 }, chosen, view);
}

/** The largest frame with these proportions, in the middle of the photo before it turns. */
export function largestFrame(ratio: number | null, photoRatio: number): CropFrame {
  if (ratio === null) return WHOLE_PHOTO;
  const width = Math.min(1, ratio / photoRatio);
  const height = Math.min(1, photoRatio / ratio);
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

/** The frame after a person dragged one of its handles by a share of the photo. */
export function draggedFrame(
  start: CropFrame,
  handle: CropHandle,
  drag: { x: number; y: number },
  ratio: number | null,
  view: CropView,
): CropFrame {
  if (handle.x === 0 && handle.y === 0) {
    // One direction after the other, so that the frame slides along the edge that stops it.
    const across = towards(start, { ...start, x: start.x + drag.x }, view);
    return towards(across, { ...across, y: start.y + drag.y }, view);
  }
  const width = Math.max(SMALLEST_SIDE, start.width + handle.x * drag.x);
  const height = Math.max(SMALLEST_SIDE, start.height + handle.y * drag.y);
  if (ratio === null) {
    const x = handle.x < 0 ? start.x + start.width - width : start.x;
    const y = handle.y < 0 ? start.y + start.height - height : start.y;
    const across = towards(start, { ...start, x, width }, view);
    return towards(across, { ...across, y, height }, view);
  }
  const shape = ratio / view.photoRatio;
  const wanted =
    handle.y === 0 ? width : handle.x === 0 ? height * shape : Math.max(width, height * shape);
  const kept = Math.max(wanted, SMALLEST_SIDE, SMALLEST_SIDE * shape);
  const size = { width: kept, height: kept / shape };
  // The opposite side or corner stays in place.
  const grown = { x: size.width - start.width, y: size.height - start.height };
  return towards(
    start,
    {
      x: start.x - (grown.x * (1 - handle.x)) / 2,
      y: start.y - (grown.y * (1 - handle.y)) / 2,
      ...size,
    },
    view,
  );
}
