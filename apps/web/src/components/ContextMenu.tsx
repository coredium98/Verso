import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SfIcon } from "./SfIcons";

export interface ContextMenuEntry {
  id: string;
  label?: string;
  /** A small picture before the label, such as the icon of an app. */
  icon?: string;
  separator?: boolean;
  destructive?: boolean;
  /** An entry without it, and without a submenu, is dimmed. */
  onSelect?: () => void;
  /** Asked as soon as the menu opens, so that the submenu is ready when the pointer reaches it. */
  loadSubmenu?: () => Promise<ContextMenuEntry[]>;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuEntry[];
  /** The button that opened the menu. It closes the menu itself. */
  opener?: HTMLElement;
  onClose: () => void;
}

const MARGIN = 8;
/** Time to reach a submenu in a straight line, over the entries between it and the pointer. */
const SUBMENU_DELAY_MS = 180;

const between = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(value, Math.max(low, high)));

/** The entries of the menu that has the focus, without those of another level. */
function enabledEntries(menu: Element | null): HTMLButtonElement[] {
  const entries = menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled') ?? [];
  return Array.from(entries).filter((entry) => entry.closest('[role="menu"]') === menu);
}

export function ContextMenu({ x, y, items, opener, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos({
      left: between(x, MARGIN, window.innerWidth - rect.width - MARGIN),
      top: between(y, MARGIN, window.innerHeight - rect.height - MARGIN),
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
        // Only the menu closes, not the view behind it.
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        // Before the view behind the menu sees the key.
        event.preventDefault();
        event.stopPropagation();
        const focused = menuRef.current?.contains(document.activeElement)
          ? document.activeElement
          : null;
        const entries = enabledEntries(focused?.closest('[role="menu"]') ?? menuRef.current);
        const step = event.key === "ArrowDown" ? 1 : -1;
        const at = entries.findIndex((entry) => entry === focused);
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
      <MenuEntries items={items} onClose={onClose} />
    </div>
  );
}

function MenuEntries({ items, onClose }: Pick<ContextMenuProps, "items" | "onClose">) {
  const [openID, setOpenID] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const openNow = useCallback((id: string | null) => {
    window.clearTimeout(timer.current);
    setOpenID(id);
  }, []);
  const openSoon = (id: string | null) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpenID(id), SUBMENU_DELAY_MS);
  };

  return items.map((entry) => {
    if (entry.separator) {
      return <div key={entry.id} className="context-menu-sep" role="separator" />;
    }
    if (entry.loadSubmenu) {
      return (
        <SubmenuEntry
          key={entry.id}
          entry={entry}
          load={entry.loadSubmenu}
          isOpen={openID === entry.id}
          onOpen={openNow}
          onPoint={() => openSoon(entry.id)}
          onClose={onClose}
        />
      );
    }
    return (
      <button
        key={entry.id}
        type="button"
        role="menuitem"
        disabled={!entry.onSelect}
        className={`context-menu-item ${entry.destructive ? "is-destructive" : ""}`}
        onMouseEnter={() => openSoon(null)}
        onClick={() => {
          entry.onSelect?.();
          onClose();
        }}
      >
        {entry.icon && <img src={entry.icon} alt="" className="context-menu-icon" />}
        {entry.label}
      </button>
    );
  });
}

interface SubmenuEntryProps {
  entry: ContextMenuEntry;
  load: () => Promise<ContextMenuEntry[]>;
  isOpen: boolean;
  /** Opens this submenu right away, or closes it. */
  onOpen: (id: string | null) => void;
  onPoint: () => void;
  onClose: () => void;
}

function SubmenuEntry({ entry, load, isOpen, onOpen, onPoint, onClose }: SubmenuEntryProps) {
  const [items, setItems] = useState<ContextMenuEntry[] | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  /** The keyboard goes to the first entry. The pointer chooses its own. */
  const mustFocus = useRef(false);
  const isShown = isOpen && items !== null;

  useEffect(() => {
    let isWanted = true;
    void load().then((loaded) => {
      if (isWanted) setItems(loaded);
    });
    return () => {
      isWanted = false;
    };
  }, [load]);

  useLayoutEffect(() => {
    const [button, submenu] = [buttonRef.current, submenuRef.current];
    if (!isShown || !button || !submenu) return;
    const beside = button.getBoundingClientRect();
    const { width, height } = submenu.getBoundingClientRect();
    const fitsRight = beside.right + width + MARGIN <= window.innerWidth;
    setPos({
      left: fitsRight ? beside.right : Math.max(MARGIN, beside.left - width),
      // The first entry is level with the one that opens the submenu.
      top: between(beside.top - 5, MARGIN, window.innerHeight - height - MARGIN),
    });
    if (mustFocus.current) enabledEntries(submenu)[0]?.focus();
    mustFocus.current = false;
  }, [isShown]);

  const openWithKeyboard = () => {
    mustFocus.current = true;
    onOpen(entry.id);
  };

  return (
    <div
      role="none"
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" && !isOpen) {
          openWithKeyboard();
        } else if (event.key === "ArrowLeft" && isOpen) {
          onOpen(null);
          buttonRef.current?.focus();
        } else {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className={`context-menu-item has-submenu ${isOpen ? "is-open" : ""}`}
        onMouseEnter={onPoint}
        // The keyboard clicks without a pointer, so without a count of clicks.
        onClick={(event) => (event.detail === 0 ? openWithKeyboard() : onOpen(entry.id))}
      >
        <span>{entry.label}</span>
        <SfIcon name="chevron.right" size={11} />
      </button>
      {isShown && (
        <div
          ref={submenuRef}
          role="menu"
          aria-label={entry.label}
          className="context-menu"
          style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
          onMouseEnter={() => onOpen(entry.id)}
        >
          <MenuEntries items={items} onClose={onClose} />
        </div>
      )}
    </div>
  );
}
