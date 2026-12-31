import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { SharedPlaceDTO } from "../types/domain";

const NO_PLACES: Array<SharedPlaceDTO | null> = [];

/**
 * The place that the photos of each group share. `null` until the core answers. A new `groups` with
 * the same photos asks again, and keeps the last answer meanwhile.
 */
export function useSharedPlaces(groups: string[][]): Array<SharedPlaceDTO | null> | null {
  const photos = JSON.stringify(groups);
  const [found, setFound] = useState({ photos, places: null as typeof NO_PLACES | null });
  useEffect(() => {
    if (groups.length === 0) return;
    let isWanted = true;
    void versoBridge
      .invoke("findSharedPlaces", { groups })
      .catch(() => NO_PLACES)
      .then((places) => {
        if (isWanted) setFound({ photos: JSON.stringify(groups), places });
      });
    return () => {
      isWanted = false;
    };
  }, [groups]);
  if (groups.length === 0) return NO_PLACES;
  return found.photos === photos ? found.places : null;
}
