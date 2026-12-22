import { useEffect } from "react";

const EVENT = "sparkytalk:data-changed";

/** The AI panel lives outside the pages; this tells the open page to load again. */
export const notifyDataChanged = () => window.dispatchEvent(new Event(EVENT));

export function useDataChanged(reload: () => void) {
  useEffect(() => {
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [reload]);
}
