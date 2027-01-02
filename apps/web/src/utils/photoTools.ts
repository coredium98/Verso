import type { BarAction } from "../components/ActionBar";
import type { TranslationCatalog } from "../i18n/types";

interface PhotoToolHandlers {
  isDisabled?: boolean;
  onRotate: (degreesClockwise: number) => void;
  /** These work on one photo. */
  onCrop?: () => void;
  onTagFaces?: () => void;
  onRestore?: () => void;
}

/** What people do most with a picture, beside it and in the large view. The menu has the others. */
export function photoTools(
  t: TranslationCatalog,
  { isDisabled, onRotate, onCrop, onTagFaces, onRestore }: PhotoToolHandlers,
): BarAction[] {
  const tools: BarAction[] = [
    {
      id: "rotate",
      title: t.rotateHint,
      icon: "rotate.left",
      isDisabled,
      onSelect: (event) => onRotate(event?.altKey ? 90 : 270),
    },
  ];
  if (onCrop)
    tools.push({ id: "crop", title: t.cropAction, icon: "crop", onSelect: () => onCrop() });
  if (onTagFaces) {
    tools.push({
      id: "nameFaces",
      title: t.studioTagFacesButton,
      icon: "person.crop.square",
      onSelect: () => onTagFaces(),
    });
  }
  if (onRestore) {
    tools.push({
      id: "restoreColors",
      title: t.scanRestoreColorButton,
      icon: "wand.and.stars",
      onSelect: () => onRestore(),
    });
  }
  return tools;
}
