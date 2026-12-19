import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { MediaMetadataDTO } from "../types/domain";

export interface VirtualGridSection {
  key: string;
  header?: ReactNode;
  entries: Array<{ item: MediaMetadataDTO; flatIndex: number }>;
}

type VirtualRow =
  | { kind: "header"; key: string; header: ReactNode }
  | {
      kind: "tiles";
      key: string;
      entries: Array<{ item: MediaMetadataDTO; flatIndex: number }>;
    };

interface VirtualizedPhotoGridProps {
  sections: VirtualGridSection[];
  scopeKey?: string;
  minTileWidth?: number;
  gap?: number;
  metaHeight?: number;
  renderTile: (item: MediaMetadataDTO, flatIndex: number) => ReactNode;
}

export function VirtualizedPhotoGrid({
  sections,
  scopeKey,
  minTileWidth = 142,
  gap = 10,
  metaHeight = 46,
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

  const rows = useMemo<VirtualRow[]>(() => {
    const out: VirtualRow[] = [];
    for (const sec of sections) {
      if (sec.header) {
        out.push({ kind: "header", key: `hdr:${sec.key}`, header: sec.header });
      }
      for (let i = 0; i < sec.entries.length; i += columnCount) {
        out.push({
          kind: "tiles",
          key: `row:${sec.key}:${i}`,
          entries: sec.entries.slice(i, i + columnCount),
        });
      }
    }
    return out;
  }, [sections, columnCount]);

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
                row.header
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
