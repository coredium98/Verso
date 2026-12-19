import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n/types";
import type { ContactFaceCropDTO, CreateContactResultDTO, UILanguage } from "../types/domain";
import { buildThumbUrl } from "../utils/thumbUrl";
import { SfIcon } from "./SfIcons";

export interface CreateContactModalProps {
  initialName: string;
  photoFilePath?: string | null;
  photoMtimeMs?: number;
  faceCrop?: ContactFaceCropDTO | null;
  language: UILanguage;
  t: TranslationCatalog;
  onCreated: (result: CreateContactResultDTO) => void;
  onClose: () => void;
}

export function splitInitialContactName(raw: string): { givenName: string; familyName: string } {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { givenName: "", familyName: "" };
  if (parts.length === 1) return { givenName: parts[0], familyName: "" };
  return {
    givenName: parts[0],
    familyName: parts.slice(1).join(" "),
  };
}

export function CreateContactModal({
  initialName,
  photoFilePath = null,
  photoMtimeMs,
  faceCrop = null,
  language,
  t,
  onCreated,
  onClose,
}: CreateContactModalProps) {
  const initialParts = splitInitialContactName(initialName);
  const [givenName, setGivenName] = useState(initialParts.givenName);
  const [familyName, setFamilyName] = useState(initialParts.familyName);
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [usePhotoAvatar, setUsePhotoAvatar] = useState(Boolean(photoFilePath));
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const avatarPreviewUrl = photoFilePath
    ? buildThumbUrl(photoFilePath, 144, {
        mtime: photoMtimeMs,
        crop: faceCrop
          ? `${faceCrop.x.toFixed(4)},${faceCrop.y.toFixed(4)},${faceCrop.width.toFixed(4)},${faceCrop.height.toFixed(4)}`
          : undefined,
      })
    : null;

  const canSubmit =
    !submitting &&
    (givenName.trim().length > 0 || familyName.trim().length > 0 || nickname.trim().length > 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await versoBridge.invoke("createContact", {
        givenName: givenName.trim(),
        familyName: familyName.trim() || null,
        nickname: nickname.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        photoFilePath: usePhotoAvatar && photoFilePath ? photoFilePath : null,
        faceCrop: usePhotoAvatar && faceCrop ? faceCrop : null,
      });
      if (!res.created && !res.alreadyExists) {
        setErrorMsg(
          res.error ??
            (language === "en"
              ? "Could not create Apple Contact."
              : "Impossible de créer le contact Apple."),
        );
        return;
      }
      onCreated(res);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="modal-backdrop create-contact-backdrop"
      data-testid="create-contact-modal"
      onClick={onClose}
    >
      <form
        className="modal-sheet create-contact-sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div className="create-contact-header">
          <div className="create-contact-avatar-shell">
            {avatarPreviewUrl && usePhotoAvatar ? (
              <img
                src={avatarPreviewUrl}
                alt={givenName || initialName}
                className="create-contact-avatar-img"
              />
            ) : (
              <div className="create-contact-avatar-fallback">
                <SfIcon name="person.crop.circle" size={32} />
              </div>
            )}
          </div>
          <div>
            <h2 className="modal-title">{t.createContactModalTitle}</h2>
            <p className="form-row-hint" style={{ marginTop: "3px" }}>
              {t.createContactModalSubtitle}
            </p>
          </div>
        </div>

        <div className="create-contact-grid">
          <label className="create-contact-field">
            <span className="create-contact-label">{t.createContactGivenNameLabel}</span>
            <input
              type="text"
              className="input-field"
              data-testid="create-contact-given-input"
              autoFocus
              value={givenName}
              onChange={(e) => setGivenName(e.target.value)}
            />
          </label>
          <label className="create-contact-field">
            <span className="create-contact-label">{t.createContactFamilyNameLabel}</span>
            <input
              type="text"
              className="input-field"
              data-testid="create-contact-family-input"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
            />
          </label>
        </div>

        <label className="create-contact-field">
          <span className="create-contact-label">{t.createContactNicknameLabel}</span>
          <input
            type="text"
            className="input-field"
            data-testid="create-contact-nickname-input"
            placeholder={t.createContactNicknamePlaceholder}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
          />
        </label>

        <div className="create-contact-grid">
          <label className="create-contact-field">
            <span className="create-contact-label">{t.createContactEmailLabel}</span>
            <input
              type="email"
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="create-contact-field">
            <span className="create-contact-label">{t.createContactPhoneLabel}</span>
            <input
              type="tel"
              className="input-field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
        </div>

        {photoFilePath && (
          <label className="create-contact-checkbox">
            <input
              type="checkbox"
              checked={usePhotoAvatar}
              onChange={(e) => setUsePhotoAvatar(e.target.checked)}
            />
            <span>{t.createContactUseAvatarLabel}</span>
          </label>
        )}

        {errorMsg && (
          <div className="create-contact-error" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t.cancelAction}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            data-testid="create-contact-submit-btn"
            disabled={!canSubmit}
          >
            {submitting ? t.createContactSavingLabel : t.createContactSubmitButton}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
