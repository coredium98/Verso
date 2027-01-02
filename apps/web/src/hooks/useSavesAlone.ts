import { useCallback, useEffect, useRef, useState } from "react";
import { isTextField } from "./useWindowKeyDown";
import { useLatest } from "./useLatest";

/**
 * Saves what the person wrote about one photo when they leave the field, or as soon as they accept a
 * proposal. Returns `true` when this text could not be saved.
 */
export function useSavesAlone<Patch extends object>(
  /** What to write. The same object until the text changes. */
  patch: Patch | null,
  /** Something else must end first: another save, or a question to the person. */
  isHeld: boolean,
  save: () => Promise<boolean>,
): boolean {
  const [refused, setRefused] = useState<Patch | null>(null);
  /** One try for each text: a file that refuses it would refuse it again. */
  const triedRef = useRef<Patch | null>(null);
  const latestRef = useLatest({ patch, isHeld, save });

  const trySave = useCallback(async () => {
    const { patch: ready, isHeld: waits, save: run } = latestRef.current;
    if (!ready || waits || triedRef.current === ready) return;
    triedRef.current = ready;
    if (!(await run())) setRefused(ready);
  }, [latestRef]);

  useEffect(() => {
    if (!isTextField(document.activeElement)) void trySave();
  }, [isHeld, patch, trySave]);

  useEffect(() => {
    const leave = (event: FocusEvent) => {
      if (isTextField(event.target)) void trySave();
    };
    document.addEventListener("focusout", leave);
    return () => document.removeEventListener("focusout", leave);
  }, [trySave]);

  return patch !== null && refused === patch;
}
