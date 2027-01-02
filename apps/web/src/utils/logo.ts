import rose from "../../../desktop-tauri/icons/128x128@2x.png";
import type { AccentColor } from "../types/domain";
import { shownAccent } from "./preferences";

/** The same logos as the window and the taskbar, in a size for the page. */
const logos = import.meta.glob<string>("../../../desktop-tauri/icons/accent/*-144.png", {
  eager: true,
  import: "default",
});

/** The logo in the colour that the person chose. Pink is the logo of Verso itself. */
export function logoInColor(color: AccentColor): string {
  return logos[`../../../desktop-tauri/icons/accent/${shownAccent(color)}-144.png`] ?? rose;
}
