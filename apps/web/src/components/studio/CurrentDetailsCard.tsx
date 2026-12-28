import type { TranslationCatalog } from "../../i18n/types";
import type { MediaMetadataDTO } from "../../types/domain";
import { SfIcon } from "../SfIcons";
import type { CurrentDetails } from "./currentDetails";

interface CurrentDetailsCardProps {
  details: CurrentDetails;
  /** The photo, when only one is selected. */
  single: MediaMetadataDTO | null;
  t: TranslationCatalog;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const STATUS_CLASS = { value: "", missing: "is-missing", mixed: "is-mixed" };

/** What the selected photos already say. */
export function CurrentDetailsCard({ details, single, t }: CurrentDetailsCardProps) {
  const rows = [
    { label: t.studioFieldDate, summary: details.date },
    { label: t.studioFieldPlace, summary: details.place },
    { label: t.studioFieldPeople, summary: details.people },
    { label: t.studioFieldStory, summary: details.story },
  ];
  return (
    <div className="grouped-tray studio-card studio-current-card">
      <div className="studio-card-title">
        <SfIcon name="info.circle" size={14} />
        <span>{t.studioCurrentHeading}</span>
      </div>
      <div className="studio-current-rows">
        {rows.map(({ label, summary }) => (
          <div key={label} className="studio-current-row">
            <span className="studio-current-label">{label}</span>
            <span
              className={`studio-current-val ${STATUS_CLASS[summary.status]}`}
              title={summary.display}
            >
              {summary.display}
            </span>
          </div>
        ))}
      </div>
      {single && (
        <div className="studio-tech-footer">
          {single.pixelWidth && single.pixelHeight
            ? `${single.pixelWidth} × ${single.pixelHeight} px · `
            : ""}
          {formatBytes(single.fileSizeBytes)}
          {single.relativeFolder ? ` · ${single.relativeFolder}` : ""}
        </div>
      )}
    </div>
  );
}
