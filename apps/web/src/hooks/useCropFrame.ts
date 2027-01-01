import { useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { CropAreaDTO, CropFrameDTO, CropFrameRequestDTO } from "../types/domain";
import { errorMessage } from "../utils/errors";

const WHOLE_PHOTO: CropAreaDTO = { x: 0, y: 0, width: 1, height: 1 };

/** The frame that a change starts from: a given one, or one that is only known when its turn comes. */
type FrameStart = CropAreaDTO | "chosen" | "shown" | "largest";

interface Change {
  request: CropFrameRequestDTO;
  start: FrameStart;
}

/** The frame of a crop. The core moves it, one change after the other. */
export function useCropFrame(onError: (message: string) => void) {
  const [shown, setShown] = useState<CropFrameDTO>({ chosen: WHOLE_PHOTO, frame: WHOLE_PHOTO });
  const [isMoving, setIsMoving] = useState(false);
  const stateRef = useRef({ last: shown, waiting: [] as Change[], isAsking: false });

  const change = async (request: CropFrameRequestDTO, start: FrameStart) => {
    const state = stateRef.current;
    const before = state.waiting.at(-1);
    // Only the last position of the mouse counts.
    if (before && typeof start === "object" && before.start === start) state.waiting.pop();
    state.waiting.push({ request, start });
    if (state.isAsking) return;
    state.isAsking = true;
    setIsMoving(true);
    try {
      for (let next = state.waiting.shift(); next; next = state.waiting.shift()) {
        const starts = { chosen: state.last.chosen, shown: state.last.frame, largest: undefined };
        const chosen = typeof next.start === "object" ? next.start : starts[next.start];
        state.last = await versoBridge.invoke("frameCrop", { ...next.request, chosen });
        setShown(state.last);
      }
    } catch (error: unknown) {
      state.waiting = [];
      onError(errorMessage(error));
    } finally {
      state.isAsking = false;
      setIsMoving(false);
    }
  };

  return {
    frame: shown.frame,
    isMoving,
    change: (request: CropFrameRequestDTO, start: FrameStart) => void change(request, start),
  };
}
