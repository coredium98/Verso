import { afterEach, expect, it } from "vitest";
import { openNativeSheet } from "../utils/nativeSheet";

const openWindow = window.open;

afterEach(() => {
  window.open = openWindow;
  delete window.webkit;
  document.body.replaceChildren();
});

it("follows the size of its content with an observer of its own page", async () => {
  const frame = document.body.appendChild(document.createElement("iframe"));
  const page = frame.contentWindow as Window & typeof globalThis;
  const sizes: unknown[] = [];
  const sheetHandler = { postMessage: async (size: unknown) => sizes.push(size) };
  const webkit = { messageHandlers: { sheet: sheetHandler } } as unknown as Window["webkit"];
  window.webkit = webkit;
  page.webkit = webkit;
  window.open = () => page;
  let changeSize = () => {};
  const observed: Element[] = [];
  // An observer of the main page would not see a change while the main page is still.
  page.ResizeObserver = class {
    constructor(onChange: ResizeObserverCallback) {
      changeSize = () => onChange([], this);
    }
    observe(target: Element) {
      observed.push(target);
    }
    unobserve() {}
    disconnect() {}
  };

  const sheet = openNativeSheet("Title");
  await expect.poll(() => observed).toEqual([sheet?.container]);
  for (const height of [325.6, 443.2]) {
    page.document.body.getBoundingClientRect = () => ({ width: 620, height }) as DOMRect;
    changeSize();
  }
  expect(sizes).toEqual([
    { width: 620, height: 326 },
    { width: 620, height: 444 },
  ]);
});
