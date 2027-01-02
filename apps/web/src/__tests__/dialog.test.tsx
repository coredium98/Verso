/// <reference types="vite/client" />
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Dialog } from "../components/Dialog";

const STYLES = import.meta.glob<string>("../styles/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

afterEach(cleanup);

/** A page with a button that opens a dialog, and that counts what reaches the page itself. */
function Page({ busy = false }: { busy?: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(0);
  const [clicksBehind, setClicksBehind] = useState(0);
  return (
    <div onClick={() => setClicksBehind((n) => n + 1)}>
      <button type="button" onClick={(e) => (e.stopPropagation(), setIsOpen(true))}>
        Open
      </button>
      <output>{`confirmed ${confirmed}, behind ${clicksBehind}`}</output>
      {isOpen && (
        <Dialog
          title="Rename"
          className="alert-dialog"
          busy={busy}
          onClose={() => setIsOpen(false)}
        >
          <input aria-label="Name" />
          <button type="button" onClick={() => setIsOpen(false)}>
            Cancel
          </button>
          <button type="button" data-default-action onClick={() => setConfirmed((n) => n + 1)}>
            Apply
          </button>
        </Dialog>
      )}
    </div>
  );
}

function openDialog() {
  const opener = screen.getByText("Open");
  opener.focus();
  fireEvent.click(opener);
  return screen.getByRole("dialog", { name: "Rename" });
}

describe("Dialog (real DOM)", () => {
  it("takes the focus, closes with Escape, and gives the focus back", () => {
    render(<Page />);
    const dialog = openDialog();
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByText("Open"));
  });

  it("presses the default button with Return, but not from another button", () => {
    render(<Page />);
    openDialog();
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Enter" });
    expect(screen.getByRole("status").textContent).toBe("confirmed 1, behind 0");
    fireEvent.keyDown(screen.getByText("Cancel"), { key: "Enter" });
    expect(screen.getByRole("status").textContent).toBe("confirmed 1, behind 0");
  });

  it("keeps Tab inside", () => {
    render(<Page />);
    openDialog();
    screen.getByText("Apply").focus();
    fireEvent.keyDown(screen.getByText("Apply"), { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByText("Apply"));
  });

  it("does not close while it works, nor when the person clicks outside", () => {
    render(<Page busy />);
    const dialog = openDialog();
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.click(document.querySelector(".dialog-backdrop") as Element);
    fireEvent.click(dialog);
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it("keeps the keys after a click outside", () => {
    render(<Page />);
    const seen: string[] = [];
    const listen = (event: KeyboardEvent) => seen.push(event.key);
    window.addEventListener("keydown", listen);
    openDialog();
    // The browser would give the focus to the page behind.
    expect(fireEvent.mouseDown(document.querySelector(".dialog-backdrop") as Element)).toBe(false);

    // Something else can still take the focus, such as another window of the computer.
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(seen).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    window.removeEventListener("keydown", listen);
    expect(seen).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves the message of an error above it", () => {
    const layerOf = (selector: string) => {
      const css = Object.values(STYLES).join("\n");
      const [, body] = new RegExp(`^\\${selector} \\{([^}]*)\\}`, "m").exec(css) ?? [];
      return Number(/z-index: (\d+)/.exec(body)?.[1]);
    };
    expect(layerOf(".error-toast")).toBeGreaterThan(layerOf(".dialog-backdrop"));
  });

  it("hides its keys and clicks from the page behind", () => {
    render(<Page />);
    const seen: string[] = [];
    const listen = (event: KeyboardEvent) => seen.push(event.key);
    window.addEventListener("keydown", listen);
    const dialog = openDialog();
    fireEvent.keyDown(dialog, { key: "z", ctrlKey: true });
    fireEvent.click(dialog);
    window.removeEventListener("keydown", listen);
    expect(seen).toEqual([]);
    expect(screen.getByRole("status").textContent).toBe("confirmed 0, behind 0");
  });
});
