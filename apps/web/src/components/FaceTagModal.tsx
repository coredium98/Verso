import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { versoBridge } from "../bridge/client";
import type { TranslationCatalog } from "../i18n/types";
import type { FaceRegionDTO, MediaMetadataDTO, UILanguage } from "../types/domain";
import { detectDesktopPlatform } from "../utils/platform";
import { buildThumbUrl } from "../utils/thumbUrl";
import { CreateContactModal } from "./CreateContactModal";

interface FaceTagModalProps {
  photo: MediaMetadataDTO;
  knownPeople: string[];
  language: UILanguage;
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

export function FaceTagModal({
  photo,
  knownPeople,
  language,
  t,
  onClose,
  onSave,
}: FaceTagModalProps) {
  const [faces, setFaces] = useState<FaceRegionDTO[]>(() => photo.faceRegions ?? []);
  const [selectedFaceID, setSelectedFaceID] = useState<string | null>(
    () => (photo.faceRegions && photo.faceRegions[0]?.id) ?? null,
  );
  const [detecting, setDetecting] = useState(false);
  const [addMode, setAddMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [contactSuggestions, setContactSuggestions] = useState<string[]>([]);
  const [creatingContactOpen, setCreatingContactOpen] = useState(false);
  const [contactCreatedNotice, setContactCreatedNotice] = useState<string | null>(null);
  const supportsAppleContacts = detectDesktopPlatform() !== "windows";

  const stageRef = useRef<HTMLDivElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{ faceID: string; mode: "move" | "resize" } | null>(null);
  const didAutoDetectRef = useRef(false);

  const selectedFace = useMemo(
    () => faces.find((f) => f.id === selectedFaceID) ?? null,
    [faces, selectedFaceID],
  );

  const runVisionDetection = useCallback(async () => {
    setDetecting(true);
    try {
      const detected = await versoBridge.invoke("detectFaces", { filePath: photo.filePath });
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
    } catch {
      // Ignore detection errors cleanly; manual mode always remains available
    } finally {
      setDetecting(false);
    }
  }, [photo.filePath]);

  // Auto-run Apple Vision once on open when photo has no saved face regions yet
  useEffect(() => {
    if (didAutoDetectRef.current) return;
    didAutoDetectRef.current = true;
    if ((photo.faceRegions ?? []).length === 0) {
      void runVisionDetection();
    }
  }, [photo.faceRegions, runVisionDetection]);

  // Escape key closes modal (unless CreateContactModal is open on top)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (creatingContactOpen) return;
      if (e.key === "Escape") {
        if (addMode) {
          setAddMode(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addMode, creatingContactOpen, onClose]);

  // Query Apple Contacts when typing a face name
  const activeName = selectedFace?.name ?? "";
  useEffect(() => {
    const q = activeName.trim();
    if (q.length < 2) {
      setContactSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void versoBridge
        .invoke("searchContacts", { query: q })
        .then((res) => {
          if (!cancelled) setContactSuggestions(res);
        })
        .catch(() => {
          if (!cancelled) setContactSuggestions([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeName]);

  const combinedSuggestions = useMemo(() => {
    const q = activeName.trim().toLowerCase();
    const seen = new Set<string>();
    const out: Array<{ name: string; source: "contacts" | "folder" }> = [];

    for (const c of contactSuggestions) {
      const key = c.toLowerCase();
      if (!seen.has(key) && key !== q) {
        seen.add(key);
        out.push({ name: c, source: "contacts" });
      }
    }
    for (const p of knownPeople) {
      const key = p.toLowerCase();
      if (!seen.has(key) && key !== q && (q.length === 0 || key.includes(q))) {
        seen.add(key);
        out.push({ name: p, source: "folder" });
      }
    }
    return out.slice(0, 7);
  }, [activeName, contactSuggestions, knownPeople]);

  const trimmedActiveName = activeName.trim();
  const hasExactAppleContact = useMemo(() => {
    const target = trimmedActiveName.toLowerCase();
    if (!target) return false;
    return contactSuggestions.some((c) => c.trim().toLowerCase() === target);
  }, [contactSuggestions, trimmedActiveName]);
  const showCreateContactOption =
    supportsAppleContacts && trimmedActiveName.length >= 2 && !hasExactAppleContact;

  const updateFace = (id: string, patch: Partial<FaceRegionDTO>) => {
    setFaces((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFace = (id: string) => {
    setFaces((prev) => {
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
    setFaces((prev) => [...prev, newFace]);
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
    setFaces((prev) =>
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

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet face-modal-sheet" onClick={(e) => e.stopPropagation()}>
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
              onClick={() => void runVisionDetection()}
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
              <p className="form-row-hint">
                {detecting ? t.faceModalDetecting : t.faceModalNoFaces}
              </p>
            ) : (
              <>
                {selectedFace && (
                  <div className="grouped-tray studio-card">
                    <div className="studio-card-title">
                      {language === "en" ? "Selected face" : "Visage sélectionné"}
                    </div>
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

                    {(combinedSuggestions.length > 0 || showCreateContactOption) && (
                      <div className="studio-place-dropdown" style={{ marginTop: "2px" }}>
                        {combinedSuggestions.map((s) => (
                          <button
                            key={`${s.source}:${s.name}`}
                            type="button"
                            className="studio-place-option"
                            onClick={() => {
                              setContactCreatedNotice(null);
                              updateFace(selectedFace.id, { name: s.name });
                            }}
                          >
                            <span className="studio-place-option-label">{s.name}</span>
                            <span className="studio-place-source">
                              {s.source === "contacts"
                                ? t.faceModalContactsHint
                                : language === "en"
                                  ? "Folder"
                                  : "Dossier"}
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
                            selectedFace.width > 0
                              ? selectedFace.height / selectedFace.width
                              : 1.25;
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
                        {face.name.trim() ||
                          `${language === "en" ? "Person" : "Personne"} #${idx + 1}`}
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
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {language === "en" ? "Cancel" : "Annuler"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {t.faceModalSaveButton}
          </button>
        </div>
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
          language={language}
          t={t}
          onCreated={(res) => {
            setCreatingContactOpen(false);
            updateFace(selectedFace.id, { name: res.displayName });
            setContactSuggestions((prev) =>
              prev.some((c) => c.toLowerCase() === res.displayName.toLowerCase())
                ? prev
                : [res.displayName, ...prev],
            );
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
    </div>,
    document.body,
  );
}
