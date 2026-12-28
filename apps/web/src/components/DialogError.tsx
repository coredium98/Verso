/** Says in the dialog why an action failed. */
export function DialogError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="dialog-error" role="alert">
      {message}
    </div>
  );
}
