import { useCallback, useRef, useState } from "react";

const CENTER = { x: 0, y: 0 };
export const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

/** Enlarges a picture and moves it with the mouse. */
export function useZoomPan() {
  const [zoom, setZoomLevel] = useState(1);
  const [pan, setPan] = useState(CENTER);
  /** Where the picture was when the mouse went down, less where the mouse was. */
  const dragRef = useRef<{ x: number; y: number } | null>(null);

  const setZoom = useCallback((level: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, level));
    setZoomLevel(next);
    if (next === 1) setPan(CENTER);
  }, []);
  const reset = useCallback(() => setZoom(1), [setZoom]);
  const stopDrag = () => {
    dragRef.current = null;
  };

  return {
    zoom,
    pan,
    setZoom,
    reset,
    zoomIn: () => setZoom(zoom + ZOOM_STEP),
    zoomOut: () => setZoom(zoom - ZOOM_STEP),
    /** Put these on the element that receives the mouse. */
    handlers: {
      onDoubleClick: () => setZoom(zoom > 1 ? 1 : 2),
      onMouseDown: (event: React.MouseEvent) => {
        if (zoom <= 1) return;
        event.preventDefault();
        dragRef.current = { x: pan.x - event.clientX, y: pan.y - event.clientY };
      },
      onMouseMove: (event: React.MouseEvent) => {
        const start = dragRef.current;
        if (start) setPan({ x: start.x + event.clientX, y: start.y + event.clientY });
      },
      onMouseUp: stopDrag,
      onMouseLeave: stopDrag,
    },
  };
}

export type ZoomPan = ReturnType<typeof useZoomPan>;
