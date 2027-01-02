import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isTyping, useWindowKeyDown } from "../hooks/useWindowKeyDown";
import type { MediaMetadataDTO } from "../types/domain";

export interface VirtualGridSection {
  key: string;
  entries: Array<{ item: MediaMetadataDTO; flatIndex: number }>;
}

type VirtualRow =
  | { kind: "header"; key: string; sectionIndex: number }
  | {
      kind: "tiles";
      key: string;
      entries: Array<{ item: MediaMetadataDTO; flatIndex: number }>;
    };

interface VirtualizedPhotoGridProps {
  /** The same list until the photos change: the rows are only made again then. */
  sections: VirtualGridSection[];
  scopeKey?: string;
  minTileWidth?: number;
  gap?: number;
  metaHeight?: number;
  /** The photo where the keyboard is, or `-1`. */
  cursorIndex?: number;
  /** Goes to another photo with the arrows. Absent while something is open over the grid. */
  onMoveCursor?: (flatIndex: number, extend: boolean) => void;
  /** Absent when the sections have no title. */
  renderHeader?: (sectionIndex: number) => ReactNode;
  renderTile: (item: MediaMetadataDTO, flatIndex: number) => ReactNode;
}

export function VirtualizedPhotoGrid({
  sections,
  scopeKey,
  minTileWidth = 142,
  gap = 10,
  metaHeight = 46,
  cursorIndex = -1,
  onMoveCursor,
  renderHeader,
  renderTile,
}: VirtualizedPhotoGridProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = el.clientWidth;
      if (next > 0) setContainerWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const effectiveWidth = containerWidth > 0 ? containerWidth : 640;
  const columnCount = Math.max(1, Math.floor((effectiveWidth + gap) / (minTileWidth + gap)));
  const tileWidth = (effectiveWidth - gap * (columnCount - 1)) / columnCount;
  // 4:3 thumbnail + 12px vertical padding + metadata text height + row gap
  const estimatedTileRowHeight = Math.round(tileWidth * 0.75 + metaHeight + 12 + gap);

  const hasHeaders = renderHeader !== undefined;
  const rows = useMemo<VirtualRow[]>(() => {
    const out: VirtualRow[] = [];
    for (const [sectionIndex, sec] of sections.entries()) {
      if (hasHeaders) out.push({ kind: "header", key: `hdr:${sec.key}`, sectionIndex });
      for (let i = 0; i < sec.entries.length; i += columnCount) {
        out.push({
          kind: "tiles",
          key: `row:${sec.key}:${i}`,
          entries: sec.entries.slice(i, i + columnCount),
        });
      }
    }
    return out;
  }, [columnCount, hasHeaders, sections]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (idx) => (rows[idx]?.kind === "header" ? 38 : estimatedTileRowHeight),
    initialRect: { width: 960, height: 640 },
    overscan: 2,
  });

  useEffect(() => {
    if (scopeKey !== undefined && scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [scopeKey]);

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, estimatedTileRowHeight, rows.length, scopeKey]);

  /** The photo that a key leads to, as it is drawn: above and below stay in the same column. */
  const targetOf = (key: string): number | undefined => {
    const tileRows = rows.flatMap((row) => (row.kind === "tiles" ? [row.entries] : []));
    const order = tileRows.flat().map((entry) => entry.flatIndex);
    const at = order.indexOf(cursorIndex);
    if (at === -1) return order[0];
    const rowIndex = tileRows.findIndex((row) =>
      row.some((entry) => entry.flatIndex === cursorIndex),
    );
    const column = tileRows[rowIndex].findIndex((entry) => entry.flatIndex === cursorIndex);
    const inRow = (row: (typeof tileRows)[number] | undefined) =>
      row?.[Math.min(column, row.length - 1)]?.flatIndex;
    switch (key) {
      case "ArrowLeft":
        return order[at - 1];
      case "ArrowRight":
        return order[at + 1];
      case "ArrowUp":
        return inRow(tileRows[rowIndex - 1]);
      case "ArrowDown":
        return inRow(tileRows[rowIndex + 1]);
      case "Home":
        return order[0];
      default:
        return order[order.length - 1];
    }
  };

  useWindowKeyDown((event) => {
    const isMove = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
    if (!onMoveCursor || !isMove.includes(event.key) || isTyping(event)) return;
    if (event.ctrlKey || event.altKey || event.defaultPrevented) return;
    event.preventDefault();
    const target = targetOf(event.key);
    if (target === undefined) return;
    onMoveCursor(target, event.shiftKey);
    const row = rows.findIndex(
      (row) => row.kind === "tiles" && row.entries.some((entry) => entry.flatIndex === target),
    );
    virtualizer.scrollToIndex(row, { align: "auto" });
  });

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div ref={scrollRef} className="virtual-grid-scroll">
      <div
        className="virtual-grid-inner"
        style={{
          height: `${virtualizer.getTotalSize()}px`,
        }}
      >
        {virtualItems.map((vRow) => {
          const row = rows[vRow.index];
          if (!row) return null;
          return (
            <div
              key={row.key}
              data-index={vRow.index}
              ref={virtualizer.measureElement}
              className="virtual-grid-row-pos"
              style={{
                transform: `translateY(${vRow.start}px)`,
                paddingBottom: `${gap}px`,
              }}
            >
              {row.kind === "header" ? (
                renderHeader?.(row.sectionIndex)
              ) : (
                <div
                  className="virtual-grid-tiles-row"
                  style={{
                    gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                    gap: `${gap}px`,
                  }}
                >
                  {row.entries.map(({ item, flatIndex }) => renderTile(item, flatIndex))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
