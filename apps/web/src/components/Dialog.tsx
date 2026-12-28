import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { openNativeSheet } from "../utils/nativeSheet";

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

interface DialogProps {
  /** Read by screen readers. The dialog shows its own heading. */
  title: string;
  className: string;
  /** The `id` of the text that explains an alert, for screen readers. */
  describedBy?: string;
  role?: "dialog" | "alertdialog";
  testID?: string;
  /** Work is running: the dialog cannot be closed. */
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Every dialog of Verso: a sheet of macOS in the Mac app, a panel over the page elsewhere.
 *
 * Escape closes it, Return presses the button marked `data-default-action`, and the keyboard stays
 * inside until it closes. A click outside does nothing, so typed text is never lost.
 */
export function Dialog({
  title,
  className,
  describedBy,
  role = "dialog",
  testID,
  busy = false,
  onClose,
  children,
}: DialogProps) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [isSheet, setIsSheet] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef(title);

  useLayoutEffect(() => {
    const previousFocus = document.activeElement;
    const sheet = openNativeSheet(titleRef.current);
    setIsSheet(sheet !== null);
    setContainer(sheet?.container ?? document.body);
    return () => {
      sheet?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (panel && !panel.contains(panel.ownerDocument.activeElement)) panel.focus();
  }, [container]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The window behind the dialog must not react to its keys.
    event.stopPropagation();
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const panel = event.currentTarget;
    const target = event.target as HTMLElement;

    if (event.key === "Escape" || (event.metaKey && event.key === ".")) {
      event.preventDefault();
      if (!busy) onClose();
    } else if (event.key === "Enter" && !["BUTTON", "TEXTAREA", "A"].includes(target.tagName)) {
      const button = panel.querySelector<HTMLButtonElement>("button[data-default-action]");
      if (button) {
        event.preventDefault();
        button.click();
      }
    } else if (event.key === "Tab") {
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      const edge = event.shiftKey ? items[0] : items[items.length - 1];
      if (target === edge || target === panel) {
        event.preventDefault();
        (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
      }
    }
  };

  if (!container) return null;

  const panel = (
    <div
      ref={panelRef}
      role={role}
      aria-modal="true"
      aria-label={title}
      aria-describedby={describedBy}
      tabIndex={-1}
      data-testid={testID}
      className={className}
      onKeyDown={handleKeyDown}
      // React also sends these to the components around the dialog, such as a photo that a click closes.
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
  return createPortal(isSheet ? panel : <div className="dialog-backdrop">{panel}</div>, container);
}
