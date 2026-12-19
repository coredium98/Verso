/**
 * Apple macOS Human Interface Guidelines & Windows 11 window chrome surface hit-testing.
 *
 * Ensures every expected chrome surface (unified toolbar, sidebar chrome, right inspector chrome,
 * and empty state background) initiates native 120Hz OS window dragging and titlebar double-click
 * zoom/minimize while never blocking:
 * - Outer 6px top/bottom/left/right window resize borders and corners
 * - Interactive controls (buttons, inputs, selects, switches, tabs, folder rows, split dividers)
 * - Fullscreen Spaces mode
 */

export const WINDOW_RESIZE_PERIMETER_PX = 6;
export const WINDOW_DRAG_MOVEMENT_THRESHOLD_PX = 2;
export const TITLEBAR_DOUBLE_CLICK_MAX_Y_PX = 72;

export const INTERACTIVE_CONTROL_SELECTOR = [
  "button",
  "input",
  "select",
  "textarea",
  "a",
  "label",
  "summary",
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="separator"]',
  '[role="slider"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[contenteditable="true"]',
  ".source-row",
  ".activity-row",
  ".split-divider",
  "[data-no-drag]",
].join(", ");

export interface ChromePointerCandidate {
  target: EventTarget | null;
  button: number;
  defaultPrevented: boolean;
  clientX: number;
  clientY: number;
  viewportWidth: number;
  viewportHeight: number;
  isFullscreen: boolean;
}

function resolveElement(target: EventTarget | null): Element | null {
  if (!target) return null;
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

export function isInteractiveControlTarget(target: EventTarget | null): boolean {
  const el = resolveElement(target);
  if (!el) return false;
  return Boolean(el.closest(INTERACTIVE_CONTROL_SELECTOR));
}

export function isWithinWindowResizePerimeter(
  clientX: number,
  clientY: number,
  viewportWidth: number,
  viewportHeight: number,
  borderPx = WINDOW_RESIZE_PERIMETER_PX,
): boolean {
  if (viewportWidth <= borderPx * 2 || viewportHeight <= borderPx * 2) {
    return true;
  }
  return (
    clientX <= borderPx ||
    clientX >= viewportWidth - borderPx ||
    clientY <= borderPx ||
    clientY >= viewportHeight - borderPx
  );
}

export function isWindowDragCandidate(candidate: ChromePointerCandidate): boolean {
  if (candidate.button !== 0 || candidate.defaultPrevented || candidate.isFullscreen) {
    return false;
  }
  if (
    isWithinWindowResizePerimeter(
      candidate.clientX,
      candidate.clientY,
      candidate.viewportWidth,
      candidate.viewportHeight,
    )
  ) {
    return false;
  }
  const el = resolveElement(candidate.target);
  if (!el) return false;
  if (isInteractiveControlTarget(el)) {
    return false;
  }
  return Boolean(el.closest('[data-window-drag="true"]'));
}

export function shouldZoomWindowOnDoubleClick(candidate: ChromePointerCandidate): boolean {
  if (!isWindowDragCandidate(candidate)) {
    return false;
  }
  const el = resolveElement(candidate.target);
  if (!el) return false;
  if (el.closest('[data-window-zoom="true"]')) {
    return true;
  }
  // Top unified titlebar band across sidebar and right inspector padding
  return candidate.clientY <= TITLEBAR_DOUBLE_CLICK_MAX_Y_PX;
}
