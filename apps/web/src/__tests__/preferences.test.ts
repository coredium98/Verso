import { afterEach, describe, expect, it } from "vitest";
import { applyPreferences, forgetOldPreferences, readOldPreferences } from "../utils/preferences";

afterEach(() => window.localStorage.clear());

describe("Preferences", () => {
  it("moves the choices of an earlier version, once", () => {
    expect(readOldPreferences()).toBeNull();
    window.localStorage.setItem("verso.appearance", "dark");
    window.localStorage.setItem("verso.textScale", "normal");
    window.localStorage.setItem("verso.highContrast", "true");
    window.localStorage.setItem("verso.autoCheckUpdates", "false");
    expect(readOldPreferences()).toEqual({
      appearance: "dark",
      highContrast: true,
      checksForUpdates: false,
    });
    forgetOldPreferences();
    expect(readOldPreferences()).toBeNull();
  });

  it("lets the styles follow the choices, and the system again", () => {
    const root = document.documentElement;
    applyPreferences({
      appearance: "light",
      accentColor: "green",
      textScale: "large",
      highContrast: true,
      checksForUpdates: true,
    });
    expect({ ...root.dataset }).toMatchObject({
      textScale: "large",
      contrast: "high",
      accent: "green",
    });
    applyPreferences({
      appearance: "system",
      accentColor: "system",
      textScale: "normal",
      highContrast: false,
      checksForUpdates: true,
    });
    for (const name of ["textScale", "contrast"]) expect(root.dataset[name]).toBeUndefined();
    // Without a choice, Windows keeps the rose of Verso.
    expect(root.dataset.accent).toBe("pink");
  });
});
