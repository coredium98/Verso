import { useEffect } from "react";

interface ConfirmDialogProps {
  title: string;
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  title,
  body,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Apple HIG Alerts: Escape or Command-Period cancels an alert.
      if (event.key === "Escape" || (event.metaKey && event.key === ".")) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  return (
    <div className="alert-backdrop" role="presentation" onMouseDown={onCancel}>
      <div
        className="alert-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="verso-alert-title"
        aria-describedby="verso-alert-body"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="verso-alert-title" className="alert-title">
          {title}
        </h2>
        <p id="verso-alert-body" className="alert-body">
          {body}
        </p>
        <div className="alert-buttons">
          <button type="button" className="btn btn-secondary" onClick={onCancel} autoFocus>
            {cancelLabel}
          </button>
          <button type="button" className="btn btn-destructive" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
