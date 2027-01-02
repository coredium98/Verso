import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { IntroductionDTO, IntroductionKind } from "../types/domain";

/** The welcome and the news: what was not seen yet when the app opens, then what the person asks for. */
export function useIntroduction(onError: (error: unknown) => void) {
  const [shown, setShown] = useState<IntroductionDTO | null>(null);

  useEffect(() => {
    let isClosed = false;
    void versoBridge
      .invoke("getIntroduction", {})
      .then((found) => {
        if (!isClosed) setShown(found);
      })
      .catch(onError);
    return () => {
      isClosed = true;
    };
  }, [onError]);

  return {
    shown,
    show: (page: IntroductionKind) =>
      void versoBridge.invoke("getIntroduction", { page }).then(setShown).catch(onError),
    close: () => {
      setShown(null);
      void versoBridge.invoke("introductionSeen", {}).catch(onError);
    },
  };
}
