import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Lets the black pill behind the current item slide between items (`.pill-track` in globals.css).
 * Measures the pressed / current child after every render and whenever the container resizes.
 */
export function useSlidingPill<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  const measure = () => {
    const track = ref.current;
    const item = track?.querySelector<HTMLElement>('[aria-pressed="true"], [aria-current="page"]');
    if (!track || !item) return track?.removeAttribute("data-pill");
    for (const [name, value] of [
      ["--x", item.offsetLeft],
      ["--y", item.offsetTop],
      ["--w", item.offsetWidth],
      ["--h", item.offsetHeight],
    ] as const) {
      track.style.setProperty(name, `${value}px`);
    }
    track.dataset.pill = "";
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return ref;
}

const COUNT_MS = 600;

/** Counts from the last shown number (0 at first) to `value`. */
export function useCountUp(value: number): number {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (reducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = from.current;
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - began) / COUNT_MS));
      from.current = Math.round(start + (value - start) * (1 - (1 - t) ** 3));
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

/**
 * React removes a dialog at once, so a lifeless copy plays the closing animation instead.
 * Call it just before the dialog leaves the page; it does nothing if the dialog stays.
 */
export function playExit(dialog: HTMLDialogElement) {
  if (reducedMotion()) return;
  const { scrollTop } = dialog;
  queueMicrotask(() => {
    if (dialog.isConnected) return;
    const ghost = document.createElement("div");
    ghost.className = "ghost";
    ghost.inert = true;
    const copy = document.createElement("div");
    copy.className = dialog.className;
    copy.append(...dialog.cloneNode(true).childNodes);
    // Cloning keeps the original values of fields, not what was typed or picked.
    const fields = "input, select, textarea";
    const originals = dialog.querySelectorAll<HTMLInputElement>(fields);
    copy.querySelectorAll<HTMLInputElement>(fields).forEach((field, i) => {
      if (field.type !== "file") field.value = originals[i]!.value;
    });
    ghost.append(copy);
    document.body.append(ghost);
    copy.scrollTop = scrollTop;
    setTimeout(() => ghost.remove(), 220);
  });
}
