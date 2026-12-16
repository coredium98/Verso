import { useEffect, useRef } from "react";

export interface ContextMenuEntry {
  id: string;
  label?: string;
  separator?: boolean;
  destructive?: boolean;
  onSelect?: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuEntry[];
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const clampedX = typeof window !== "undefined" ? Math.min(x, window.innerWidth - 200) : x;
  const clampedY = typeof window !== "undefined" ? Math.min(y, window.innerHeight - 180) : y;

  return (
    <div
      ref={menuRef}
      role="menu"
      className="context-menu"
      style={{ left: `${Math.max(8, clampedX)}px`, top: `${Math.max(8, clampedY)}px` }}
    >
      {items.map((entry) =>
        entry.separator ? (
          <div key={entry.id} className="context-menu-sep" role="separator" />
        ) : (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            className={`context-menu-item ${entry.destructive ? "is-destructive" : ""}`}
            onClick={() => {
              entry.onSelect?.();
              onClose();
            }}
          >
            {entry.label}
          </button>
        ),
      )}
    </div>
  );
}
