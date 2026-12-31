import { useEffect, useState } from "react";
import { versoBridge } from "../bridge/client";
import type { SharedPlaceDTO } from "../types/domain";

const NO_PLACES: Array<SharedPlaceDTO | null> = [];

/**
 * The place that the photos of each group share. `null` until the core answers. `groups` must stay
 * the same between two renders, and change when the photos do.
 */
export function useSharedPlaces(groups: string[][]): Array<SharedPlaceDTO | null> | null {
  const [found, setFound] = useState({ groups, places: null as typeof NO_PLACES | null });
  useEffect(() => {
    if (groups.length === 0) return;
    let isWanted = true;
    void versoBridge
      .invoke("findSharedPlaces", { groups })
      .catch(() => NO_PLACES)
      .then((places) => {
        if (isWanted) setFound({ groups, places });
      });
    return () => {
      isWanted = false;
    };
  }, [groups]);
  if (groups.length === 0) return NO_PLACES;
  return found.groups === groups ? found.places : null;
}
