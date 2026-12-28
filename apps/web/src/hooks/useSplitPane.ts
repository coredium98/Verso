import { useEffect, useState } from "react";
import { readLayout, saveLayout } from "../utils/layoutStorage";

/** Widths in points. The shares are parts of the window, so the photos always keep enough room. */
const PANES = {
  sidebar: { initial: 248, min: 176, minAtLaunch: 188, max: 340, share: 0.3, shareOnResize: 0.28 },
  inspector: {
    initial: 300,
    min: 220,
    minAtLaunch: 240,
    max: 440,
    share: 0.32,
    shareOnResize: 0.3,
  },
} as const;

const KEYBOARD_STEP = 12;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

type Side = keyof typeof PANES;

/** The closest width that the window allows. It is remembered. */
function chooseWidth(side: Side, width: number): number {
  const { min, max, share } = PANES[side];
  const allowed = clamp(width, min, clamp(Math.floor(window.innerWidth * share), min, max));
  saveLayout(`${side}Width`, allowed);
  return allowed;
}

/** The width of the sidebar or of the inspector, and whether it is shown. */
export function useSplitPane(side: Side) {
  const pane = PANES[side];
  const [width, setWidth] = useState(() => {
    const saved = Number(readLayout(`${side}Width`));
    return saved > 0 ? clamp(saved, pane.minAtLaunch, pane.max) : pane.initial;
  });
  const [isCollapsed, setIsCollapsed] = useState(() => readLayout(`${side}Collapsed`) === "true");
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const fitWindow = () => {
      const available = Math.floor(window.innerWidth * pane.shareOnResize);
      setWidth((current) => Math.min(current, clamp(available, pane.min, pane.max)));
    };
    fitWindow();
    window.addEventListener("resize", fitWindow);
    return () => window.removeEventListener("resize", fitWindow);
  }, [pane]);

  // The pointer can leave the divider while it is dragged.
  useEffect(() => {
    if (!isDragging) return;
    const follow = (event: MouseEvent) => {
      const { clientX } = event;
      setWidth(chooseWidth(side, side === "sidebar" ? clientX : window.innerWidth - clientX));
    };
    const release = () => setIsDragging(false);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", follow);
    window.addEventListener("mouseup", release);
    return () => {
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      window.removeEventListener("mousemove", follow);
      window.removeEventListener("mouseup", release);
    };
  }, [isDragging, side]);

  return {
    width,
    isCollapsed,
    isDragging,
    toggle: () => {
      saveLayout(`${side}Collapsed`, !isCollapsed);
      setIsCollapsed(!isCollapsed);
    },
    startDragging: () => setIsDragging(true),
    reset: () => {
      setWidth(pane.initial);
      saveLayout(`${side}Width`, pane.initial);
    },
    /** Moves the divider with the arrow keys. */
    nudge: (key: "ArrowLeft" | "ArrowRight") => {
      const grows = (key === "ArrowRight") === (side === "sidebar");
      setWidth(chooseWidth(side, width + (grows ? KEYBOARD_STEP : -KEYBOARD_STEP)));
    },
  };
}

export type SplitPane = ReturnType<typeof useSplitPane>;
