import { afterEach, expect, it, vi } from "vitest";
import { openNativeSheet } from "../utils/nativeSheet";

afterEach(() => {
  vi.restoreAllMocks();
  delete window.webkit;
  document.body.replaceChildren();
});

it("follows the size of its content with an observer of its own page", async () => {
  const frame = document.body.appendChild(document.createElement("iframe"));
  const page = frame.contentWindow as Window & typeof globalThis;
  const postMessage = vi.fn(async () => true);
  const webkit = { messageHandlers: { sheet: { postMessage } } } as unknown as Window["webkit"];
  window.webkit = webkit;
  page.webkit = webkit;
  vi.spyOn(window, "open").mockReturnValue(page);
  let changeSize = () => {};
  const observe = vi.fn();
  // An observer of the main page would not see a change while the main page is still.
  page.ResizeObserver = class {
    constructor(onChange: ResizeObserverCallback) {
      changeSize = () => onChange([], this);
    }
    observe = observe;
    unobserve() {}
    disconnect() {}
  };

  const sheet = openNativeSheet("Title");
  await expect.poll(() => observe.mock.calls).toEqual([[sheet?.container]]);
  const size = vi.spyOn(page.document.body, "getBoundingClientRect");
  for (const height of [325.6, 443.2]) {
    size.mockReturnValue({ width: 620, height } as DOMRect);
    changeSize();
  }
  expect(postMessage.mock.calls).toEqual([
    [{ width: 620, height: 326 }],
    [{ width: 620, height: 444 }],
  ]);
});
