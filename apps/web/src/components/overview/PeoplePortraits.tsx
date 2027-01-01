import type { TranslationCatalog } from "../../i18n/types";
import type { FolderTodoFound } from "../../hooks/useFolderTodo";
import type { MediaMetadataDTO, PersonInFolderDTO } from "../../types/domain";
import { portraitUrl } from "../../utils/thumbUrl";
import { SfIcon } from "../SfIcons";

const PORTRAIT_SIZE = 96;

interface PeoplePortraitsProps {
  people: PersonInFolderDTO[];
  photos: Map<string, MediaMetadataDTO>;
  found: FolderTodoFound;
  t: TranslationCatalog;
  onOpen: (name: string) => void;
}

/** Everyone in the folder. A click shows the photos of that person. */
export function PeoplePortraits({ people, photos, found, t, onOpen }: PeoplePortraitsProps) {
  const { isFindingFaces, hasLocalPhotos, findFaces } = found;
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
          {isFindingFaces && <span className="form-row-hint">{t.peopleClustersIndexing}</span>}
          <button
            type="button"
            className="btn btn-quiet studio-compact-btn"
            disabled={isFindingFaces || !hasLocalPhotos}
            onClick={() => void findFaces()}
          >
            {t.overviewFindFaces}
          </button>
        </div>
      </div>
      {people.length === 0 ? (
        <p className="form-row-hint">{t.overviewNoPeopleYet}</p>
      ) : (
        <div className="overview-people-grid">
          {people.map(({ name, photoCount, portrait }) => (
            <button
              key={name}
              type="button"
              className="overview-person-card"
              onClick={() => onOpen(name)}
            >
              <div className="overview-person-avatar-wrap">
                <img
                  src={portraitUrl(portrait, PORTRAIT_SIZE, photos.get(portrait.filePath))}
                  alt={name}
                  loading="lazy"
                  className="overview-person-avatar"
                />
              </div>
              <span className="overview-person-name" title={name}>
                {name}
              </span>
              <span className="overview-person-count">{photoCount}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
