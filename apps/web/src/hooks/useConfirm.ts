import { useState } from "react";

/**
 * Runs what a dialog confirms, then closes it. When nothing was done, the dialog stays with what was
 * typed: the reason is above it.
 */
export function useConfirm(onClose: () => void) {
  const [isBusy, setIsBusy] = useState(false);

  const confirm = async (action: () => Promise<boolean>) => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      if (await action()) onClose();
    } finally {
      setIsBusy(false);
    }
  };

  return { isBusy, confirm };
}
