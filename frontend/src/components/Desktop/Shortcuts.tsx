import { useEffect } from "react";

/** Keys that type into a field, so a key of ours must not take them. */
const FIELD = "input, textarea, select, [contenteditable]";

/** Shown on the screen, in the element itself and in every box around it. */
function visible(element: HTMLElement) {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (
      node.hasAttribute("hidden") ||
      node.hasAttribute("inert") ||
      node.getAttribute("aria-hidden") === "true" ||
      getComputedStyle(node).display === "none"
    )
      return false;
  }
  return getComputedStyle(element).visibility !== "hidden";
}

/** A dialog that is open takes every key. */
function dialogOpen() {
  return [
    ...document.querySelectorAll<HTMLElement>(
      "[role=dialog], [role=alertdialog]",
    ),
  ].some(visible);
}

/**
 * Listens for the keys of wide screens. An element with `data-key="x"` is
 * pressed by the key `x`: the last one on the screen. Packet 1L.
 */
export function Shortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat)
        return;
      if (dialogOpen()) return;

      const focused = document.activeElement;
      const inField = focused instanceof HTMLElement && focused.matches(FIELD);
      if (inField) {
        // Escape leaves a field, and every other key is typing.
        if (event.key === "Escape") {
          event.preventDefault();
          focused.blur();
        }
        return;
      }

      const key = event.key.toLowerCase();
      const targets = [
        ...document.querySelectorAll<HTMLElement>("[data-key]"),
      ].filter(
        (element) =>
          element.dataset.key === key &&
          visible(element) &&
          !element.matches(":disabled"),
      );
      const target = targets.at(-1);
      if (!target) return;

      event.preventDefault();
      if (target.matches("input, textarea, select")) target.focus();
      else target.click();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return null;
}
