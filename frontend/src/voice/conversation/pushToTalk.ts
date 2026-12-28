/**
 * The microphone button, held as in a messenger. Hold it while you talk and let go
 * to send. Slide left to throw it away, or up to keep talking without the finger. A
 * tap talks without the finger from the start, which is also the way for a keyboard
 * and a screen reader. ADR 0030.
 */
import type { Grip } from "@/components/Voice/state";
import { startTalking, talk } from "@/voice/conversation/talk";
import { useRef, type MouseEvent, type PointerEvent } from "react";

/** Shorter than this is a tap. */
const TAP_MS = 350;
/** How far the finger slides. */
const AWAY_PX = 80;
const UP_PX = 64;

/** Follows the finger of now. */
let finger: AbortController | null = null;

/**
 * A phone makes a click of a touch, at a place where "Send" may be by now. The
 * button itself is asked, because it hears the end of its touch even when it is no
 * longer on the screen.
 */
function withoutClick(button: EventTarget) {
  const touch = new AbortController();
  const { signal } = touch;
  const onEnd = (event: Event) => {
    if (event.cancelable) event.preventDefault();
    touch.abort();
  };
  button.addEventListener("touchend", onEnd, { passive: false, signal });
  button.addEventListener("touchcancel", () => touch.abort(), { signal });
}

/** Follows this finger until it lets go. False when voice is off. */
function follow(event: PointerEvent): boolean {
  const { pointerId, clientX, clientY } = event;
  if (!startTalking("hold")) return false;
  if (event.pointerType === "touch") withoutClick(event.currentTarget);
  const began = performance.now();
  let grip: Grip = "hold";
  const hold = (next: Grip) => {
    if (next === grip) return;
    grip = next;
    talk.hold(next);
  };

  finger?.abort();
  const mine = (finger = new AbortController());
  // The bar goes while the panel is there, and the button with it. So the window
  // follows the finger.
  const on = (
    name: "pointermove" | "pointerup" | "pointercancel",
    then: (event: globalThis.PointerEvent) => void,
  ) =>
    window.addEventListener(
      name,
      (event) => {
        if (event.pointerId === pointerId) then(event);
      },
      { capture: true, signal: mine.signal },
    );

  on("pointermove", (event) => {
    const left = clientX - event.clientX;
    const up = clientY - event.clientY;
    if (up > UP_PX && up > left) {
      mine.abort();
      hold("free");
    } else hold(left > AWAY_PX ? "drop" : "hold");
  });
  on("pointerup", () => {
    mine.abort();
    if (grip === "drop") talk.cancel();
    else if (performance.now() - began < TAP_MS) hold("free");
    else talk.send();
  });
  // The system took the finger, for a permission or a call. I still decide.
  on("pointercancel", () => {
    mine.abort();
    hold("free");
  });
  return true;
}

export interface TalkButton {
  onPointerDown: (event: PointerEvent) => void;
  onClick: (event: MouseEvent) => void;
  onContextMenu: (event: MouseEvent) => void;
}

/** What makes a button the microphone. `onNoVoice` when there is no voice. */
export function useTalkButton(onNoVoice?: () => void): TalkButton {
  const wasFollowed = useRef(false);
  return {
    onPointerDown: (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      wasFollowed.current = follow(event);
    },
    onClick: (event) => {
      // The click at the end of a press. One of a keyboard has no `detail`.
      const isEnd = wasFollowed.current && event.detail !== 0;
      wasFollowed.current = false;
      if (!isEnd && !startTalking("free")) onNoVoice?.();
    },
    // A long touch would open the menu of the browser.
    onContextMenu: (event) => event.preventDefault(),
  };
}
