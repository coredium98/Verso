import { useAIIndexProgress } from "../hooks/useAIIndexProgress";
import { grouped } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { AIIndexProgressDTO } from "../types/domain";
import { SfIcon } from "./SfIcons";

/**
 * Listens to the analysis, which speaks for each photo. Only these few lines are drawn again, not the
 * whole window.
 */
export function LiveAnalysisProgress({ t }: { t: TranslationCatalog }) {
  const { progress, setPaused } = useAIIndexProgress();
  return <AnalysisProgress progress={progress} t={t} onTogglePaused={setPaused} />;
}

interface AnalysisProgressProps {
  progress: AIIndexProgressDTO | null;
  t: TranslationCatalog;
  onTogglePaused: (paused: boolean) => void;
}

/** How far the analysis of the photos is, while there is something left. */
export function AnalysisProgress({ progress, t, onTogglePaused }: AnalysisProgressProps) {
  if (!progress || progress.totalCount === 0) return null;
  const { isIndexing, isPaused, processedCount, totalCount } = progress;
  if (!isIndexing && !(isPaused && processedCount < totalCount)) return null;
  return (
    <div className="sidebar-ai-progress" data-testid="sidebar-ai-progress">
      <div className="sidebar-ai-progress-top">
        <span className="sidebar-ai-progress-label">
          <SfIcon name="sparkles" size={12} />
          <span>{isPaused ? t.aiProgressPausedLabel : t.aiProgressIndexingLabel}</span>
        </span>
        <span className="sidebar-ai-progress-count">
          {grouped(processedCount)} / {grouped(totalCount)}
        </span>
      </div>
      <div className="sidebar-ai-progress-track">
        <div
          className="sidebar-ai-progress-fill"
          style={{ width: `${Math.min(100, Math.round((processedCount / totalCount) * 100))}%` }}
        />
      </div>
      <button
        type="button"
        className="btn btn-quiet sidebar-ai-pause-btn"
        data-testid="sidebar-ai-pause-btn"
        onClick={() => onTogglePaused(!isPaused)}
      >
        {isPaused ? t.resumeAll : t.pauseAll}
      </button>
    </div>
  );
}
