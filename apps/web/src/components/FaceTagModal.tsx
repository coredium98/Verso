import { fill } from "../i18n/fill";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { versoBridge } from "../bridge/client";
import { suggestNames, useContactSearch } from "../hooks/useContactSearch";
import type { TranslationCatalog } from "../i18n/types";
import type { FaceRegionDTO, MediaMetadataDTO } from "../types/domain";
import { useDiscardQuestion } from "../hooks/useDiscardQuestion";
import { hasAppleServices } from "../utils/platform";
import { buildThumbUrl } from "../utils/thumbUrl";
import { CreateContactModal } from "./CreateContactModal";
import { Dialog } from "./Dialog";

const MAX_NAME_SUGGESTIONS = 7;

interface FaceTagModalProps {
  photo: MediaMetadataDTO;
  knownPeople: string[];
  t: TranslationCatalog;
  onClose: () => void;
  onSave: (faces: FaceRegionDTO[]) => Promise<void>;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function regionsOverlap(a: FaceRegionDTO, b: FaceRegionDTO): boolean {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return dx < (a.width + b.width) * 0.35 && dy < (a.height + b.height) * 0.35;
}

export function FaceTagModal({ photo, knownPeople, t, onClose, onSave }: FaceTagModalProps) {
  const [faces, setFaces] = useState<FaceRegionDTO[]>(() => photo.faceRegions ?? []);
  const [selectedFaceID, setSelectedFaceID] = useState<string | null>(
    () => (photo.faceRegions && photo.faceRegions[0]?.id) ?? null,
  );
  const hasSavedFaces = (photo.faceRegions ?? []).length > 0;
  // A photo without faces is analyzed as soon as this opens.
  /** The faces that Verso found alone are not work to lose. */
  const [hasChanges, setHasChanges] = useState(false);
  const { close, question } = useDiscardQuestion(hasChanges, onClose, t);
  const [detecting, setDetecting] = useState(!hasSavedFaces);
  const [addMode, setAddMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creatingContactOpen, setCreatingContactOpen] = useState(false);
  const [contactCreatedNotice, setContactCreatedNotice] = useState<string | null>(null);
  const supportsAppleContacts = hasAppleServices();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{ faceID: string; mode: "move" | "resize" } | null>(null);
  const didAutoDetectRef = useRef(false);

  const selectedFace = useMemo(
    () => faces.find((f) => f.id === selectedFaceID) ?? null,
    [faces, selectedFaceID],
  );

  const findFaces = useCallback(() => {
    const showFaces = (detected: FaceRegionDTO[]) =>
      setFaces((prev) => {
        if (prev.length === 0) {
          if (detected.length > 0) {
            setSelectedFaceID(detected[0].id);
          }
          return detected;
        }
        const merged = [...prev];
        for (const candidate of detected) {
          if (!merged.some((existing) => regionsOverlap(existing, candidate))) {
            merged.push(candidate);
          }
        }
        return merged;
      });
    void versoBridge
      .invoke("detectFaces", { filePath: photo.filePath })
      .then(showFaces)
      // Without an answer, the person can still draw the faces.
      .catch(() => {})
      .finally(() => setDetecting(false));
  }, [photo.filePath]);

  const runVisionDetection = () => {
    setDetecting(true);
    findFaces();
  };

  // Auto-run Apple Vision once on open when photo has no saved face regions yet
  useEffect(() => {
    if (didAutoDetectRef.current) return;
    didAutoDetectRef.current = true;
    if (!hasSavedFaces) findFaces();
  }, [findFaces, hasSavedFaces]);

  const activeName = selectedFace?.name ?? "";
  const trimmedActiveName = activeName.trim();
  const { contacts, addContact, hasExactContact } = useContactSearch(activeName);
  const nameSuggestions = useMemo(
    () => suggestNames(activeName, contacts, knownPeople, MAX_NAME_SUGGESTIONS),
    [activeName, contacts, knownPeople],
  );
  const showCreateContactOption =
    supportsAppleContacts && trimmedActiveName.length >= 2 && !hasExactContact;

  const editFaces: typeof setFaces = (next) => {
    setHasChanges(true);
    setFaces(next);
  };

  const updateFace = (id: string, patch: Partial<FaceRegionDTO>) => {
    editFaces((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFace = (id: string) => {
    editFaces((prev) => {
      const next = prev.filter((f) => f.id !== id);
      if (selectedFaceID === id) {
        setSelectedFaceID(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!addMode || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = clamp((e.clientX - rect.left) / rect.width, 0.05, 0.95);
    const y = clamp((e.clientY - rect.top) / rect.height, 0.05, 0.95);
    const newFace: FaceRegionDTO = {
      id: `manual-${Date.now()}`,
      name: "",
      x,
      y,
      width: 0.14,
      height: 0.18,
      source: "manual",
    };
    editFaces((prev) => [...prev, newFace]);
    setSelectedFaceID(newFace.id);
    setAddMode(false);
    window.setTimeout(() => nameInputRef.current?.focus(), 30);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = clamp((e.clientX - rect.left) / rect.width, 0.02, 0.98);
    const py = clamp((e.clientY - rect.top) / rect.height, 0.02, 0.98);

    if (drag.mode === "move") {
      updateFace(drag.faceID, { x: clamp(px, 0.04, 0.96), y: clamp(py, 0.04, 0.96) });
      return;
    }

    // Resize circle smoothly from its center as the user drags the edge handle outward/inward
    editFaces((prev) =>
      prev.map((f) => {
        if (f.id !== drag.faceID) return f;
        const dxPx = (px - f.x) * rect.width;
        const dyPx = (py - f.y) * rect.height;
        const radiusPx = Math.max(14, Math.hypot(dxPx, dyPx));
        const nextWidth = clamp((radiusPx * 2) / rect.width, 0.05, 0.85);
        const nextHeight = clamp((radiusPx * 2) / rect.height, 0.05, 0.85);
        return { ...f, width: nextWidth, height: nextHeight };
      }),
    );
  };

  const handlePointerUp = () => {
    dragStateRef.current = null;
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(faces);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const previewUrl = buildThumbUrl(photo.filePath, 960, { mtime: photo.modifiedAtUnixMs });

  return (
    <Dialog
      title={t.faceModalTitle}
      className="modal-sheet face-modal-sheet"
      busy={saving}
      onClose={addMode ? () => setAddMode(false) : close}
    >
      <div className="face-modal-header">
        <div>
          <h2 className="modal-title">{t.faceModalTitle}</h2>
          <p className="form-row-hint" style={{ marginTop: "2px" }}>
            {photo.filename} · {t.faceModalHint}
          </p>
        </div>
        <div className="face-modal-header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={detecting}
            onClick={runVisionDetection}
          >
            {detecting ? t.faceModalDetecting : t.faceModalDetectButton}
          </button>
          <button
            type="button"
            className={`btn ${addMode ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setAddMode((v) => !v)}
          >
            {addMode ? t.faceModalAddManualActive : t.faceModalAddManualButton}
          </button>
        </div>
      </div>

      <div className="face-modal-body">
        {/* Interactive photo canvas with face circles */}
        <div className="face-stage-shell">
          <div
            ref={stageRef}
            className={`face-stage ${addMode ? "is-adding" : ""}`}
            onClick={handleStageClick}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <img
              src={previewUrl}
              alt={photo.filename}
              className="face-stage-img"
              draggable={false}
            />

            {faces.map((face, index) => {
              const isSelected = face.id === selectedFaceID;
              return (
                <div
                  key={face.id}
                  className={`face-box ${isSelected ? "is-selected" : ""}`}
                  style={{
                    left: `${face.x * 100}%`,
                    top: `${face.y * 100}%`,
                    width: `${face.width * 100}%`,
                    height: `${face.height * 100}%`,
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedFaceID(face.id);
                    window.setTimeout(() => nameInputRef.current?.focus(), 20);
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedFaceID(face.id);
                    dragStateRef.current = { faceID: face.id, mode: "move" };
                  }}
                >
                  {isSelected && (
                    <span
                      className="face-resize-handle"
                      title={t.faceModalSizeLabel}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedFaceID(face.id);
                        dragStateRef.current = { faceID: face.id, mode: "resize" };
                      }}
                    />
                  )}
                  <span className="face-box-label">{face.name.trim() || `#${index + 1}`}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right side: list of faces + name/Contacts editor */}
        <div className="face-sidebar">
          {faces.length === 0 ? (
            <p className="form-row-hint">{detecting ? t.faceModalDetecting : t.faceModalNoFaces}</p>
          ) : (
            <>
              {selectedFace && (
                <div className="grouped-tray studio-card">
                  <div className="studio-card-title">{t.selectedFaceHeading}</div>
                  <input
                    ref={nameInputRef}
                    type="text"
                    className="input-field"
                    placeholder={t.faceModalNamePlaceholder}
                    value={selectedFace.name}
                    onChange={(e) => {
                      setContactCreatedNotice(null);
                      updateFace(selectedFace.id, { name: e.target.value });
                    }}
                  />

                  {(nameSuggestions.length > 0 || showCreateContactOption) && (
                    <div className="studio-place-dropdown" style={{ marginTop: "2px" }}>
                      {nameSuggestions.map((s) => (
                        <button
                          key={s.name}
                          type="button"
                          className="studio-place-option"
                          onClick={() => {
                            setContactCreatedNotice(null);
                            updateFace(selectedFace.id, { name: s.name });
                          }}
                        >
                          <span className="studio-place-option-label">{s.name}</span>
                          <span className="studio-place-source">
                            {s.isContact ? t.faceModalContactsHint : t.folderSourceLabel}
                          </span>
                        </button>
                      ))}
                      {showCreateContactOption && (
                        <button
                          type="button"
                          className="studio-place-option create-contact-option"
                          data-testid="face-modal-create-contact-btn"
                          onClick={() => setCreatingContactOpen(true)}
                        >
                          <span className="studio-place-option-label">
                            + {t.createContactButtonLabel.replace("{name}", trimmedActiveName)}
                          </span>
                          <span className="studio-place-source">{t.faceModalContactsHint}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {contactCreatedNotice && (
                    <div className="create-contact-inline-notice" role="status">
                      ✓ {contactCreatedNotice}
                    </div>
                  )}

                  <label className="face-size-row">
                    <span className="form-row-hint">{t.faceModalSizeLabel}</span>
                    <input
                      type="range"
                      min={6}
                      max={45}
                      value={Math.round(selectedFace.width * 100)}
                      onChange={(e) => {
                        const w = Number(e.target.value) / 100;
                        const ratio =
                          selectedFace.width > 0 ? selectedFace.height / selectedFace.width : 1.25;
                        updateFace(selectedFace.id, {
                          width: w,
                          height: clamp(w * ratio, 0.06, 0.6),
                        });
                      }}
                    />
                  </label>
                </div>
              )}

              <div className="face-list">
                {faces.map((face, idx) => (
                  <div
                    key={face.id}
                    className={`face-list-row ${face.id === selectedFaceID ? "is-active" : ""}`}
                    onClick={() => {
                      setSelectedFaceID(face.id);
                      window.setTimeout(() => nameInputRef.current?.focus(), 20);
                    }}
                  >
                    <span className="face-list-name">
                      {face.name.trim() || fill(t.unnamedPersonLabel, { number: idx + 1 })}
                    </span>
                    <button
                      type="button"
                      className="btn btn-quiet"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFace(face.id);
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={close}>
          {t.cancelAction}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-default-action
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {t.faceModalSaveButton}
        </button>
      </div>
      {creatingContactOpen && selectedFace && (
        <CreateContactModal
          initialName={trimmedActiveName}
          photoFilePath={photo.filePath}
          photoMtimeMs={photo.modifiedAtUnixMs}
          faceCrop={{
            x: selectedFace.x,
            y: selectedFace.y,
            width: selectedFace.width,
            height: selectedFace.height,
          }}
          t={t}
          onCreated={(res) => {
            setCreatingContactOpen(false);
            updateFace(selectedFace.id, { name: res.displayName });
            addContact(res.displayName);
            setContactCreatedNotice(
              (res.alreadyExists
                ? t.createContactExistsNotice
                : t.createContactCreatedNotice
              ).replace("{name}", res.displayName),
            );
          }}
          onClose={() => setCreatingContactOpen(false)}
        />
      )}
      {question}
    </Dialog>
  );
}
