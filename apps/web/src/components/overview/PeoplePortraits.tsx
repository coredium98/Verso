import type { TranslationCatalog } from "../../i18n/types";
import type { PeopleAnalysis } from "../../hooks/usePeopleAnalysis";
import type { PersonStat } from "../../utils/folderStats";
import { SfIcon } from "../SfIcons";

interface PeoplePortraitsProps {
  people: PersonStat[];
  analysis: PeopleAnalysis;
  t: TranslationCatalog;
  onOpen: (name: string) => void;
}

/** Everyone in the folder. A click shows the photos of that person. */
export function PeoplePortraits({ people, analysis, t, onOpen }: PeoplePortraitsProps) {
  const { isAnalyzing, hasLocalPhotos, analyze } = analysis;
  return (
    <section className="grouped-tray overview-section">
      <div className="overview-section-header">
        <h3 className="studio-card-title overview-heading-with-icon">
          <SfIcon name="person.crop.circle" size={16} />
          <span>
            {t.overviewPeopleHeading} ({people.length})
          </span>
        </h3>
        <div className="pane-actions">
          {isAnalyzing && <span className="form-row-hint">{t.peopleClustersIndexing}</span>}
          <button
            type="button"
            className="btn btn-quiet studio-compact-btn"
            disabled={isAnalyzing || !hasLocalPhotos}
            onClick={() => void analyze(true)}
          >
            {t.overviewFindFaces}
          </button>
        </div>
      </div>
      {people.length === 0 ? (
        <p className="form-row-hint">{t.overviewNoPeopleYet}</p>
      ) : (
        <div className="overview-people-grid">
          {people.map(({ key, name, count, portraitUrl }) => (
            <button
              key={key}
              type="button"
              className="overview-person-card"
              onClick={() => onOpen(name)}
            >
              <div className="overview-person-avatar-wrap">
                <img
                  src={portraitUrl}
                  alt={name}
                  loading="lazy"
                  className="overview-person-avatar"
                />
              </div>
              <span className="overview-person-name" title={name}>
                {name}
              </span>
              <span className="overview-person-count">{count}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
