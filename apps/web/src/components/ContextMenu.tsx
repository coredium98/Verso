import { useEffect, useLayoutEffect, useRef, useState } from "react";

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
  /** The button that opened the menu. It closes the menu itself. */
  opener?: HTMLElement;
  onClose: () => void;
}

export function ContextMenu({ x, y, items, opener, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || typeof window === "undefined") {
      setPos({ left: x, top: y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
    setPos({
      left: Math.max(margin, Math.min(x, maxLeft)),
      top: Math.max(margin, Math.min(y, maxTop)),
    });
  }, [x, y, items.length]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !opener?.contains(target)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        // Before the view behind the menu sees the key.
        event.preventDefault();
        event.stopPropagation();
        const entries = Array.from(menuRef.current?.querySelectorAll("button") ?? []);
        const step = event.key === "ArrowDown" ? 1 : -1;
        const at = entries.findIndex((entry) => entry === document.activeElement);
        const next = at === -1 && step === -1 ? entries.length - 1 : at + step;
        entries[(next + entries.length) % entries.length]?.focus();
      }
    };

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [opener, onClose]);

  return (
    <div
      ref={menuRef}
      role="menu"
      className="context-menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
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
