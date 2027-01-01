import { Dialog } from "./Dialog";

interface ConfirmDialogProps {
  title: string;
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  /** Confirming loses nothing. */
  isSafe?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  title,
  body,
  cancelLabel,
  confirmLabel,
  isSafe = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog
      title={title}
      role="alertdialog"
      className="alert-dialog"
      describedBy="verso-alert-body"
      onClose={onCancel}
    >
      <h2 className="alert-title">{title}</h2>
      <p id="verso-alert-body" className="alert-body">
        {body}
      </p>
      <div className="alert-buttons">
        <button type="button" className="btn btn-secondary" onClick={onCancel} autoFocus>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn ${isSafe ? "btn-primary" : "btn-destructive"}`}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
