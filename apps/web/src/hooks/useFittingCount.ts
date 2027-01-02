import { useEffect, useState, type RefObject } from "react";

/**
 * How many children of a bar stand on its first line. The styles of the bar let the others wrap to a
 * line that is cut, so that the browser does the measuring.
 */
export function useFittingCount(barRef: RefObject<HTMLElement | null>, count: number): number {
  const [fitting, setFitting] = useState(count);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const places = Array.from(bar.children).filter((child) => child instanceof HTMLElement);
    // It also answers before the first picture of the bar.
    const observer = new ResizeObserver(() => {
      const cut = places.findIndex(
        (place) => place.offsetTop > places[0].offsetTop || place.offsetWidth > bar.clientWidth,
      );
      setFitting(cut === -1 ? places.length : cut);
    });
    // A longer label moves the others as much as a narrower bar.
    for (const element of [bar, ...places]) observer.observe(element);
    return () => observer.disconnect();
  }, [barRef, count]);

  return Math.min(fitting, count);
}
