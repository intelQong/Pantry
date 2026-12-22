import { useEffect, type RefObject } from "react";

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select, textarea, a[href]';

/**
 * Keyboard focus for a modal: moves in when it opens, cycles inside it, and
 * goes back to whatever opened it.
 *
 * Not a native <dialog>, which would do this for free: showModal() puts it in
 * the browser's top layer, above every toast, and the sheets report their save
 * errors as toasts.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const opener = document.activeElement;
    // An autoFocus field inside has already claimed it.
    const inside = el.contains(opener);
    if (!inside) el.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = el.querySelectorAll<HTMLElement>(FOCUSABLE);
      const first = all[0];
      const last = all[all.length - 1];
      if (!first || !last) return;
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("keydown", onKey);
      if (!inside && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [ref, active]);
}
