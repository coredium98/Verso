import { usePeopleAnalysis } from "../hooks/usePeopleAnalysis";
import type { TranslationCatalog } from "../i18n/types";
import type { ApplyMetadataBatchResultDTO, MediaMetadataDTO } from "../types/domain";
import { FaceGroups } from "./people/FaceGroups";
import { SfIcon } from "./SfIcons";

interface PeopleClusterBannerProps {
  ruleID: string;
  relativeSubfolderPath: string | null;
  items: MediaMetadataDTO[];
  streamingMetadata: boolean;
  knownPeopleNames: string[];
  t: TranslationCatalog;
  onQuickLook: (filePath: string) => void;
  onBatchApplied: (result: ApplyMetadataBatchResultDTO, summaryMessage: string) => void;
  onError: (message: string) => void;
}

/** The faces of the photos on screen that wait for a name. */
export function PeopleClusterBanner({
  ruleID,
  relativeSubfolderPath,
  items,
  streamingMetadata,
  t,
  onError,
  ...faces
}: PeopleClusterBannerProps) {
  const { scope, groups, isAnalyzing, hasLocalPhotos, analyze } = usePeopleAnalysis({
    ruleID,
    relativeSubfolderPath,
    items,
    streamingMetadata,
    onError,
  });
  // Beside the photos, an empty banner would only make them jump.
  if (groups.length === 0) return null;
  return (
    <section className="people-cluster-banner" data-no-window-drag="true">
      <div className="people-cluster-header">
        <div className="people-cluster-title-row">
          <SfIcon name="sparkles" size={15} />
          <strong className="people-cluster-title">{t.peopleClustersHeading}</strong>
          <span className="people-cluster-privacy-pill">{t.peopleClustersLocalBadge}</span>
          {isAnalyzing && <span className="form-row-hint">{t.peopleClustersIndexing}</span>}
        </div>
        <button
          type="button"
          className="btn btn-quiet studio-compact-btn"
          disabled={isAnalyzing || !hasLocalPhotos}
          onClick={() => void analyze(true)}
        >
          {t.peopleClusterRescanButton}
        </button>
      </div>
      <FaceGroups
        scope={scope}
        groups={groups}
        refresh={analyze}
        t={t}
        onError={onError}
        {...faces}
      />
    </section>
  );
}
