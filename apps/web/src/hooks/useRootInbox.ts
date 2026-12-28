import { useCallback, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { InboxRoutingDecisionDTO, RootInboxPreviewDTO } from "../types/domain";

/** The files dropped beside the subfolders, waiting to be sorted. */
export function useRootInbox(onError: (error: unknown) => void) {
  const [pending, setPending] = useState<{ ruleID: string; preview: RootInboxPreviewDTO } | null>(
    null,
  );

  const open = useCallback(
    async (ruleID: string) => {
      try {
        const preview = await versoBridge.invoke("previewRootInbox", { ruleID });
        if (preview.totalFiles > 0) setPending({ ruleID, preview });
      } catch (error: unknown) {
        onError(error);
      }
    },
    [onError],
  );

  const changePrefix = (command: "addIgnoredRootPrefix" | "removeIgnoredRootPrefix") => {
    return async (prefix: string) => {
      if (!pending) return;
      const { ruleID } = pending;
      setPending({ ruleID, preview: await versoBridge.invoke(command, { ruleID, prefix }) });
    };
  };

  return {
    pending,
    open,
    close: () => setPending(null),
    addIgnoredPrefix: changePrefix("addIgnoredRootPrefix"),
    removeIgnoredPrefix: changePrefix("removeIgnoredRootPrefix"),
    /** Closes the dialog and gives what to send. */
    take: (decisions: InboxRoutingDecisionDTO[]) => {
      setPending(null);
      return pending && { ruleID: pending.ruleID, decisions };
    },
  };
}
