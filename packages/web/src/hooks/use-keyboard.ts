import { useEffect } from "preact/hooks";
import type { RefObject } from "preact";

/** The class on <html> while a phone's on-screen keyboard is up for the word box. */
export const KEYBOARD_CLASS = "kb-open";

/** The visible area must shrink by at least this share before we call the keyboard open. */
const SHRINK = 0.85;

/** Phones and tablets: a coarse pointer and no hover. A laptop with a touch screen still has a mouse. */
export function isTouchDevice(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse) and (hover: none)").matches
  );
}

/**
 * True when the word box has focus and the visible height has dropped well below the tallest
 * seen, which is what an on-screen keyboard does. Without visualViewport, focus alone counts.
 */
export function keyboardOpen(input: { focused: boolean; viewHeight: number | null; tallest: number }): boolean {
  if (!input.focused) return false;
  if (input.viewHeight === null || !(input.tallest > 0)) return true;
  return input.viewHeight < input.tallest * SHRINK;
}

/**
 * On a phone, fold the dock down while the keyboard is up so the graph stays in view.
 * Sets KEYBOARD_CLASS on <html>, and pins the app to the visible area so iOS does not
 * scroll the graph away. Does nothing on a desktop.
 */
export function useMobileKeyboard(inputRef: RefObject<HTMLInputElement>) {
  useEffect(() => {
    if (!isTouchDevice()) return;
    const root = document.documentElement;
    const view = window.visualViewport ?? null;
    let tallest = view?.height ?? window.innerHeight;
    let frame = 0;

    function apply() {
      frame = 0;
      const height = view?.height ?? null;
      // A rotation or a closed keyboard can make the view taller. Remember the tallest.
      if (height !== null && document.activeElement !== inputRef.current) tallest = Math.max(height, window.innerHeight);
      const open = keyboardOpen({
        focused: document.activeElement === inputRef.current && inputRef.current !== null,
        viewHeight: height,
        tallest,
      });
      root.classList.toggle(KEYBOARD_CLASS, open);
      if (open && view) {
        root.style.setProperty("--vvh", `${view.height}px`);
        root.style.setProperty("--vvtop", `${view.offsetTop}px`);
      } else {
        root.style.removeProperty("--vvh");
        root.style.removeProperty("--vvtop");
      }
    }

    function schedule() {
      if (frame === 0) frame = window.requestAnimationFrame(apply);
    }

    function onOrientation() {
      tallest = 0;
      window.setTimeout(() => {
        tallest = Math.max(view?.height ?? 0, window.innerHeight);
        schedule();
      }, 400);
    }

    const input = inputRef.current;
    input?.addEventListener("focus", schedule);
    input?.addEventListener("blur", schedule);
    view?.addEventListener("resize", schedule);
    view?.addEventListener("scroll", schedule);
    window.addEventListener("orientationchange", onOrientation);
    schedule();
    return () => {
      input?.removeEventListener("focus", schedule);
      input?.removeEventListener("blur", schedule);
      view?.removeEventListener("resize", schedule);
      view?.removeEventListener("scroll", schedule);
      window.removeEventListener("orientationchange", onOrientation);
      if (frame !== 0) window.cancelAnimationFrame(frame);
      root.classList.remove(KEYBOARD_CLASS);
      root.style.removeProperty("--vvh");
      root.style.removeProperty("--vvtop");
    };
  }, [inputRef]);
}
