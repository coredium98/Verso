import { useState } from "react";
import { fill } from "../i18n/fill";
import type { TranslationCatalog } from "../i18n/types";
import type { AccentColor, IntroductionDTO } from "../types/domain";
import { logoInColor } from "../utils/logo";
import { Dialog } from "./Dialog";
import { SfIcon, type SfIconName } from "./SfIcons";

interface IntroductionDialogProps {
  introduction: IntroductionDTO;
  /** Nothing is watched yet: the last page opens the first folder. */
  needsFolder: boolean;
  accentColor: AccentColor;
  t: TranslationCatalog;
  onChooseFolder: () => void;
  onClose: () => void;
}

/** A few pages with large icons and little text. They can be left at any time. */
export function IntroductionDialog({
  introduction: { kind, pages },
  needsFolder,
  accentColor,
  t,
  onChooseFolder,
  onClose,
}: IntroductionDialogProps) {
  const [index, setIndex] = useState(0);
  const isLast = index === pages.length - 1;
  const choosesFolder = isLast && needsFolder && kind === "welcome";
  const next = () => {
    if (!isLast) return setIndex(index + 1);
    onClose();
    if (choosesFolder) onChooseFolder();
  };
  const endLabel = choosesFolder ? t.introductionChooseFolder : t.introductionDone;

  return (
    <Dialog title={pages[index].title} className="modal-sheet introduction" onClose={onClose}>
      {/* Every page takes the place of the longest one, so that the buttons never move. */}
      <div className="introduction-pages" aria-live="polite">
        {pages.map((page, number) => (
          <section key={page.title} aria-hidden={number !== index}>
            {number === 0 && <img src={logoInColor(accentColor)} alt="" width={72} height={72} />}
            <h2>{page.title}</h2>
            <p className="introduction-note">{page.note}</p>
            <ul>
              {page.items.map((item) => (
                <li key={item.title}>
                  <SfIcon name={item.symbol as SfIconName} size={30} />
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {pages.length > 1 && (
        <div
          className="introduction-dots"
          role="img"
          aria-label={fill(t.introductionPage, { page: index + 1, count: pages.length })}
        >
          {pages.map((page, number) => (
            <span key={page.title} className={number === index ? "is-current" : ""} />
          ))}
        </div>
      )}
      <div className="introduction-buttons">
        <div>
          {index > 0 && (
            <button type="button" className="btn" onClick={() => setIndex(index - 1)}>
              {t.introductionBack}
            </button>
          )}
        </div>
        <div>
          {(!isLast || choosesFolder) && (
            <button type="button" className="btn" onClick={onClose}>
              {t.introductionLater}
            </button>
          )}
          <button type="button" className="btn btn-primary" data-default-action onClick={next}>
            {isLast ? endLabel : t.introductionContinue}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
