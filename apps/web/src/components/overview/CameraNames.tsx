import { useAction } from "../../hooks/useAction";
import type { RunCommand } from "../../hooks/usePhotoFiles";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type { FolderTodoDTO } from "../../types/domain";

const SAMPLES = 3;

interface CameraNamesProps {
  folder: { ruleID: string; relativeSubfolderPath: string | null };
  names: FolderTodoDTO["cameraNames"];
  t: TranslationCatalog;
  runCommand: RunCommand;
  refresh: () => Promise<void>;
  dismiss: (keys: string[]) => Promise<void>;
  onError: (message: string) => void;
}

/** The photos that still have the name that a camera gave can take the one of their folder. */
export function CameraNames({
  folder,
  names: { filePaths, samples, dismissKey },
  t,
  runCommand,
  refresh,
  dismiss,
  onError,
}: CameraNamesProps) {
  const { running, run } = useAction(onError);
  const rename = () =>
    run("rename", async () => {
      await runCommand("executeNumberExisting", { ...folder, onlyCameraNames: true });
      await refresh();
    });
  return (
    <div data-testid="camera-names">
      <ul>
        {samples.slice(0, SAMPLES).map(({ originalFilename, newFilename }) => (
          <li key={originalFilename}>
            {originalFilename} → <strong>{newFilename}</strong>
          </li>
        ))}
      </ul>
      <div className="key-photo-actions">
        <button
          type="button"
          className="btn btn-quiet"
          disabled={running !== null}
          onClick={() => void run("dismiss", () => dismiss([dismissKey]))}
        >
          {t.cameraNamesKeep}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={running !== null}
          onClick={() => void rename()}
        >
          {fill(t.cameraNamesRename, { count: filePaths.length })}
        </button>
      </div>
    </div>
  );
}
