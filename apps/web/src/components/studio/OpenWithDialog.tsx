import { useEffect, useState } from "react";
import { versoBridge } from "../../bridge/client";
import { useLatest } from "../../hooks/useLatest";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { PhotoAppDTO } from "../../types/domain";
import { errorMessage } from "../../utils/errors";
import { hasAppleServices } from "../../utils/platform";
import { Dialog } from "../Dialog";

interface OpenWithDialogProps {
  filePaths: string[];
  t: TranslationCatalog;
  onError: (message: string) => void;
  onClose: () => void;
}

/** Opens photos in another app. Verso shows what that app saved as soon as it is on the disk. */
export function OpenWithDialog({ filePaths, t, onError, onClose }: OpenWithDialogProps) {
  const [apps, setApps] = useState<PhotoAppDTO[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const onErrorRef = useLatest(onError);
  const title = fill(t.openWithTitle, { count: filePaths.length });

  useEffect(() => {
    let isShown = true;
    versoBridge
      .invoke("listPhotoApps", { filePaths })
      .then((found) => {
        if (!isShown) return;
        setApps(found);
        setChosen(found[0]?.id ?? null);
      })
      .catch((error: unknown) => {
        if (!isShown) return;
        setApps([]);
        onErrorRef.current(errorMessage(error));
      });
    return () => {
      isShown = false;
    };
  }, [filePaths, onErrorRef]);

  const open = (appID?: string) => {
    onClose();
    versoBridge
      .invoke("openPhotosWith", { filePaths, appID })
      .catch((error: unknown) => onError(errorMessage(error)));
  };

  return (
    <Dialog title={title} className="alert-dialog trim-dialog" onClose={onClose}>
      <h2 className="alert-title">{title}</h2>
      <p className="muted-note">{t.openWithHint}</p>
      <div className="move-folder-list" role="listbox" aria-label={title}>
        {apps?.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            role="option"
            aria-selected={id === chosen}
            className={`move-folder-row ${id === chosen ? "is-selected" : ""}`}
            onClick={() => setChosen(id)}
            onDoubleClick={() => open(id)}
          >
            <span>{name}</span>
          </button>
        ))}
        {apps?.length === 0 && <p className="muted-note">{t.openWithNoApp}</p>}
      </div>
      <div className="alert-buttons">
        {/* Windows asks for one file at a time. */}
        {(hasAppleServices() || filePaths.length === 1) && (
          <button type="button" className="btn" onClick={() => open()}>
            {t.openWithOther}
          </button>
        )}
        <button type="button" className="btn" onClick={onClose}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={chosen === null}
          onClick={() => {
            if (chosen !== null) open(chosen);
          }}
        >
          {t.openWithConfirm}
        </button>
      </div>
    </Dialog>
  );
}
