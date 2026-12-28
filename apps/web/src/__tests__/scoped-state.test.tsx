import { act, cleanup, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useLatest } from "../hooks/useLatest";
import { useChange, useScopedState } from "../hooks/useScopedState";

afterEach(cleanup);

describe("useScopedState", () => {
  it("starts again with each folder and never shows the state of the previous one", () => {
    const onScreen: string[] = [];
    const { result, rerender } = renderHook(
      ({ folder }) => {
        const [draft, setDraft] = useScopedState(folder, () => `name of ${folder}`);
        useLayoutEffect(() => {
          onScreen.push(`${folder}: ${draft}`);
        });
        return setDraft;
      },
      { initialProps: { folder: "A" } },
    );
    act(() => result.current("typed"));
    rerender({ folder: "B" });
    expect(onScreen).toEqual(["A: name of A", "A: typed", "B: name of B"]);
  });

  it("keeps what is typed while the folder stays the same", () => {
    const { result, rerender } = renderHook(() => useScopedState("A", ""));
    act(() => result.current[1]("typed"));
    rerender();
    expect(result.current[0]).toBe("typed");
  });
});

describe("useChange", () => {
  it("runs once for each change, and not at first", () => {
    const changes: number[] = [];
    const { rerender } = renderHook(({ value }) => useChange(value, () => changes.push(value)), {
      initialProps: { value: 1 },
    });
    expect(changes).toEqual([]);
    rerender({ value: 1 });
    rerender({ value: 2 });
    rerender({ value: 2 });
    expect(changes).toEqual([2]);
  });
});

describe("useLatest", () => {
  it("gives the value on the screen to code that runs later", () => {
    const { result, rerender } = renderHook(({ value }) => useLatest(value), {
      initialProps: { value: "first" },
    });
    const later = () => result.current.current;
    rerender({ value: "second" });
    expect(later()).toBe("second");
  });
});
