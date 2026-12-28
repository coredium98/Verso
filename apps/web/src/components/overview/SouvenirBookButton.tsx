import { useState } from "react";
import { versoBridge } from "../../bridge/client";
import { fill } from "../../i18n/fill";
import type { TranslationCatalog } from "../../i18n/types";
import type {
  MediaMetadataDTO,
  SouvenirBookLayout,
  SouvenirBookTheme,
  UILanguage,
} from "../../types/domain";
import { errorMessage } from "../../utils/errors";
import { isLocalPhoto } from "../../utils/photoFields";
import { ExportBookDialog } from "../ExportBookDialog";
import { SfIcon } from "../SfIcons";

interface SouvenirBookButtonProps {
  items: MediaMetadataDTO[];
  title: string;
  subtitle: string;
  language: UILanguage;
  t: TranslationCatalog;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** Makes a PDF album of the photos. */
export function SouvenirBookButton({
  items,
  title,
  subtitle,
  language,
  t,
  onStatusNotice,
  onError,
}: SouvenirBookButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const photos = items.filter(isLocalPhoto);
  if (photos.length === 0) return null;

  const exportBook = async (options: {
    title: string;
    subtitle: string;
    layout: SouvenirBookLayout;
    theme: SouvenirBookTheme;
    sortChronologically: boolean;
  }) => {
    setIsExporting(true);
    try {
      const book = await versoBridge.invoke("exportSouvenirBookPdf", {
        filePaths: photos.map((photo) => photo.filePath),
        ...options,
        subtitle: options.subtitle.trim() || null,
        language,
      });
      setIsOpen(false);
      if (!book.cancelled && book.outputPath) {
        const { pageCount: pages, photoCount: count } = book;
        onStatusNotice(fill(t.bookCreatedNotice, { pages, count }));
      }
    } catch (error: unknown) {
      onError(errorMessage(error));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn btn-secondary"
        data-testid="overview-export-book-btn"
        onClick={() => setIsOpen(true)}
      >
        <SfIcon name="square.and.arrow.up" size={14} />
        <span>{t.exportBookButton}</span>
      </button>
      {isOpen && (
        <ExportBookDialog
          defaultTitle={title}
          defaultSubtitle={subtitle}
          photoCount={photos.length}
          exporting={isExporting}
          t={t}
          onConfirm={(options) => void exportBook(options)}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}
