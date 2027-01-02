import { useEffect } from "react";
import type { TranslationCatalog } from "../i18n";
import { fill } from "../i18n/fill";
import { choosePhotoEditor, readPhotoApps } from "../utils/photoAppStore";
import { useLatest } from "./useLatest";
import type { NewNotice } from "./useAppSnapshot";

/** Says once that an app that was just installed can edit photos. */
export function useNewPhotoApps(
  t: TranslationCatalog,
  isActive: boolean,
  onNotice: (notice: NewNotice) => void,
  onError: (error: unknown) => void,
) {
  const latest = useLatest({ t, onNotice, onError });

  // The person can come back from installing an app.
  useEffect(() => {
    if (!isActive) return;
    const tell = async () => {
      const app = await readPhotoApps(true);
      if (!app) return;
      const { t: words, onNotice: show, onError: fail } = latest.current;
      show({
        message: fill(words.newPhotoApp, { app: app.name }),
        action: {
          label: fill(words.useApp, { app: app.name }),
          run: () => void choosePhotoEditor(app.id).catch(fail),
        },
      });
    };
    // Nobody asked: a reading that fails says nothing.
    void tell().catch(() => undefined);
  }, [isActive, latest]);
}
