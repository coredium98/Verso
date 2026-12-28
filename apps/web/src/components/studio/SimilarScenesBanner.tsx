import type { SimilarScenes } from "../../hooks/useSimilarScenes";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import { buildThumbUrl } from "../../utils/thumbUrl";
import { SfIcon } from "../SfIcons";

interface SimilarScenesBannerProps {
  scenes: SimilarScenes;
  isApplying: boolean;
  t: TranslationCatalog;
  onApply: () => void;
  onDismiss: () => void;
}

/** Offers to copy what was just saved to photos of the same scene. */
export function SimilarScenesBanner({
  scenes: { matches, label },
  isApplying,
  t,
  onApply,
  onDismiss,
}: SimilarScenesBannerProps) {
  const count = matches.length;
  return (
    <div
      className="similar-scene-banner"
      data-testid="similar-scene-propagation-banner"
      role="region"
    >
      <div className="similar-scene-banner-left">
        <div className="similar-scene-thumbs" aria-hidden="true">
          {matches.slice(0, 4).map((match) => (
            <img
              key={match.filePath}
              src={buildThumbUrl(match.filePath, 72)}
              alt={match.filename}
              className="similar-scene-thumb"
            />
          ))}
        </div>
        <div className="similar-scene-copy">
          <div className="similar-scene-title">
            <SfIcon name="sparkles" size={13} />
            <span>{fill(t.similarSceneBannerTitle, { count })}</span>
          </div>
          <span className="form-row-hint">
            {label} · {matches[0].similarityPct}%
          </span>
        </div>
      </div>
      <div className="similar-scene-actions">
        <button
          type="button"
          className="btn btn-primary studio-compact-btn"
          data-testid="similar-scene-apply-btn"
          disabled={isApplying}
          onClick={onApply}
        >
          {fill(t.similarSceneApplyButton, { count })}
        </button>
        <button
          type="button"
          className="btn btn-quiet studio-compact-btn"
          disabled={isApplying}
          onClick={onDismiss}
        >
          {t.similarSceneDismissButton}
        </button>
      </div>
    </div>
  );
}
