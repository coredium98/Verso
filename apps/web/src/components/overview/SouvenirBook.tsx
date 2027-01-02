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
import { ExportBookDialog } from "../ExportBookDialog";

interface SouvenirBookProps {
  photos: MediaMetadataDTO[];
  title: string;
  subtitle: string;
  language: UILanguage;
  t: TranslationCatalog;
  onStatusNotice: (message: string) => void;
  onError: (message: string) => void;
  onClose: () => void;
}

/** Asks how the PDF album of the photos should look, then makes it. */
export function SouvenirBook({
  photos,
  title,
  subtitle,
  language,
  t,
  onStatusNotice,
  onError,
  onClose,
}: SouvenirBookProps) {
  const [isExporting, setIsExporting] = useState(false);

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
      onClose();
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
    <ExportBookDialog
      defaultTitle={title}
      defaultSubtitle={subtitle}
      photoCount={photos.length}
      exporting={isExporting}
      t={t}
      onConfirm={(options) => void exportBook(options)}
      onClose={onClose}
    />
  );
}
