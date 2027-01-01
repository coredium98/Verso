/**
 * Real sheets of macOS for the dialogs of the interface.
 *
 * The Mac app shows a page opened with `window.open` as a sheet attached to its window. React draws
 * the dialog in that page, so every system shares the same dialogs. Only the Mac app registers the
 * `sheet` message handler: elsewhere, `openNativeSheet` answers `null`.
 */
export interface NativeSheet {
  container: HTMLElement;
  close: () => void;
}

interface SheetMessageHandler {
  postMessage(message: { width: number; height: number }): Promise<unknown>;
}

type SheetHost = { webkit?: { messageHandlers?: { sheet?: SheetMessageHandler } } };

/** Language, theme, contrast and text size: the attributes that the main page sets on its root. */
function copyRootAttributes(from: HTMLElement, to: HTMLElement) {
  const isOwn = (name: string) => name === "style" || name === "data-native-sheet";
  for (const name of to.getAttributeNames()) {
    if (!isOwn(name) && !from.hasAttribute(name)) to.removeAttribute(name);
  }
  for (const { name, value } of Array.from(from.attributes)) {
    if (!isOwn(name)) to.setAttribute(name, value);
  }
}

function copyLook(from: Document, page: Window): Promise<unknown> {
  const to = page.document;
  copyRootAttributes(from.documentElement, to.documentElement);
  const root = to.documentElement;
  root.dataset.nativeSheet = "true";
  // In a sheet, `vw` and `vh` measure the sheet itself. Dialogs are sized from the main window: the
  // sheet opens with its size, while the main page can be only a panel of it.
  root.style.setProperty("--window-width", `${page.innerWidth || window.innerWidth}px`);
  root.style.setProperty("--window-height", `${page.innerHeight || window.innerHeight}px`);

  const loading: Promise<unknown>[] = [];
  for (const node of from.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')) {
    const copy = to.importNode(node, true);
    if (node instanceof HTMLLinkElement) {
      (copy as HTMLLinkElement).href = node.href;
      loading.push(
        new Promise((done) => {
          copy.addEventListener("load", done);
          copy.addEventListener("error", done);
        }),
      );
    }
    to.head.append(copy);
  }
  return Promise.all(loading);
}

export function openNativeSheet(title: string): NativeSheet | null {
  if (!(window as SheetHost).webkit?.messageHandlers?.sheet) return null;
  const page = window.open("about:blank");
  const handler = (page as SheetHost | null)?.webkit?.messageHandlers?.sheet;
  if (!page || !handler) {
    page?.close();
    return null;
  }

  // Without a document type, the old rules of the web would stretch the page to the whole window.
  page.document.open();
  page.document.write("<!doctype html>");
  page.document.close();
  page.document.title = title;
  const container = page.document.body;
  // The sheet appears with its first size, and then follows its content. The observer belongs to the
  // page of the sheet: one of the main page only wakes up when the main page is drawn again.
  const { ResizeObserver: SheetResizeObserver } = page as Window & typeof globalThis;
  const sizes = new SheetResizeObserver(() => {
    const { width, height } = container.getBoundingClientRect();
    if (width > 0 && height > 0) {
      void handler.postMessage({ width: Math.ceil(width), height: Math.ceil(height) });
    }
  });
  // The settings change the look of Verso while their own sheet is open.
  const look = new MutationObserver(() =>
    copyRootAttributes(document.documentElement, page.document.documentElement),
  );
  look.observe(document.documentElement, { attributes: true });
  let isOpen = true;
  void copyLook(document, page).then(() => {
    if (isOpen) sizes.observe(container);
  });

  return {
    container,
    close: () => {
      isOpen = false;
      sizes.disconnect();
      look.disconnect();
      page.close();
    },
  };
}
