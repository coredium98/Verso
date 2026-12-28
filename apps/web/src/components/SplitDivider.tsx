import type { SplitPane } from "../hooks/useSplitPane";

/** The line between two panes. Drag it, use the arrow keys, or double-click to go back. */
export function SplitDivider({ pane, label }: { pane: SplitPane; label: string }) {
  return (
    <div
      className={`split-divider ${pane.isDragging ? "is-dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      onMouseDown={(event) => {
        event.preventDefault();
        pane.startDragging();
      }}
      onDoubleClick={pane.reset}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        pane.nudge(event.key);
      }}
    />
  );
}
