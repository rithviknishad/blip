/**
 * Talking to Blip. The panel takes the place of the command bar, so the map
 * stays in view and can still be moved. It only draws a state: no sound, no
 * network. Mount it as the last part of `.bottom`. Packet 2D.
 */
import { mapInsetsAtom } from "@/atoms/map";
import { BlipMark } from "@/components/Common/BlipMark";
import { Button } from "@/components/ui/button";
import { isLatin } from "@/components/Voice/heard";
import type { VoiceAnswer, VoiceState } from "@/components/Voice/state";
import "@/components/Voice/voice.css";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { useSetAtom } from "jotai";
import { ArrowUpIcon, MicOffIcon, WifiOffIcon, XIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";

/** The gap between the panel and the bottom of a phone screen. */
const BOTTOM_GAP = 18;
/** Up to this many answers are large buttons. More become a row to swipe. */
const LARGE_ANSWERS = 2;
const BARS = 7;

type OpenState = Exclude<VoiceState, { type: "closed" }>;

interface VoiceOverlayProps {
  state: VoiceState;
  /** "That's it": what was heard is all of it. */
  onSendNow: () => void;
  onStop: () => void;
  onAnswer: (answer: VoiceAnswer) => void;
  onRetry: () => void;
  onTypeInstead: () => void;
  /** A tap while Blip talks. */
  onInterrupt: () => void;
  onClose: () => void;
}

export function VoiceOverlay({ state, ...handlers }: VoiceOverlayProps) {
  if (state.type === "closed") return null;
  return <Panel state={state} {...handlers} />;
}

function Panel({
  state,
  onSendNow,
  onStop,
  onAnswer,
  onRetry,
  onTypeInstead,
  onInterrupt,
  onClose,
}: Omit<VoiceOverlayProps, "state"> & { state: OpenState }) {
  const { t } = useTranslation(["voice", "director", "map", "common"]);
  const panel = useRef<HTMLElement>(null);
  const lineId = useId();
  const focusFieldNext = useFocus(panel, state.type);
  useEscape(panel, onClose);
  useMapInsets(panel);

  const mine = state.type === "listening" || state.type === "thinking";
  const said = mine && state.words.trim() !== "";
  const line = useLine(state);

  const typeInstead = (main = false) => (
    <Button
      variant={main ? "primary" : "secondary"}
      onClick={() => {
        focusFieldNext();
        onTypeInstead();
      }}
    >
      {t("type_instead")}
    </Button>
  );
  const retry = (
    <Button variant="primary" onClick={onRetry}>
      {t("map:retry")}
    </Button>
  );

  let actions: ReactNode = null;
  switch (state.type) {
    case "question":
      if (state.answers.length === 0) break;
      actions = <Answers answers={state.answers} onAnswer={onAnswer} />;
      break;
    case "silent":
      actions = (
        <>
          {retry}
          {typeInstead()}
        </>
      );
      break;
    case "error":
      // Trying again cannot help: the device has to allow it first.
      actions =
        state.code === "permission_denied" ? (
          typeInstead(true)
        ) : (
          <>
            {retry}
            {typeInstead()}
          </>
        );
      break;
    case "offline":
      actions = typeInstead(true);
  }

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={t("talk")}
      aria-describedby={lineId}
      className="voice glass"
    >
      {/* While I talk it is one row, as high as the bar it stands in for. */}
      <div
        className={cn(
          "flex",
          state.type === "listening" ? "items-end" : "items-start",
        )}
      >
        {state.type === "listening" ? (
          <Button
            variant="icon"
            className="size-12"
            aria-label={t("stop")}
            onClick={onStop}
          >
            <XIcon aria-hidden />
          </Button>
        ) : (
          <Mark type={state.type} />
        )}
        <div
          className={cn(
            "flex min-h-12 min-w-0 flex-1 flex-col justify-center py-2",
            state.type === "listening" ? "pl-1" : "pl-3",
          )}
        >
          <p
            id={lineId}
            // My own words are not read back to me.
            aria-live={mine ? "off" : "polite"}
            className={cn(
              "text-lg leading-snug font-[550] wrap-anywhere",
              mine && "heard",
              mine && !said && "text-ink-soft",
            )}
          >
            <span>{line}</span>
          </p>
          {state.type === "thinking" && (
            <p className="flex items-center gap-1 text-sm text-ink-soft">
              {t("director:thinking")}
              <span aria-hidden className="dots">
                <i />
                <i />
                <i />
              </span>
            </p>
          )}
          {state.type === "speaking" && (
            <button
              type="button"
              className="tap-anywhere self-start text-left text-sm text-ink-soft"
              onClick={onInterrupt}
            >
              {t("speaking")}
            </button>
          )}
        </div>
        {state.type === "listening" || state.type === "speaking" ? (
          <>
            <Wave level={state.type === "listening" ? state.level : null} />
            {/* It comes with the first word. */}
            {state.type === "listening" && said && (
              <button
                type="button"
                className="send"
                aria-label={t("send_now")}
                onClick={onSendNow}
              >
                <ArrowUpIcon aria-hidden strokeWidth={2.25} />
              </button>
            )}
          </>
        ) : (
          <Button
            variant="icon"
            className="size-12"
            aria-label={t("common:actions.close")}
            onClick={onClose}
          >
            <XIcon aria-hidden />
          </Button>
        )}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </section>
  );
}

/** My words, or what Blip says. Words in another script never reach the screen. */
function useLine(state: OpenState): string {
  const { t } = useTranslation("voice");
  switch (state.type) {
    case "listening":
    case "thinking":
      if (!state.words.trim()) return t("listening");
      return isLatin(state.words) ? state.words : t("heard_other");
    case "answer":
    case "question":
    case "speaking":
      return state.line;
    case "silent":
      return t("heard_nothing");
    case "error":
      return t(state.code === "permission_denied" ? "mic_denied" : "failed");
    case "offline":
      return t("offline");
  }
}

/** Who is talking: nothing for me, the mark of Blip, or what is wrong. */
function Mark({ type }: { type: OpenState["type"] }) {
  if (type === "listening" || type === "thinking") return null;
  const Icon =
    type === "error" ? MicOffIcon : type === "offline" ? WifiOffIcon : null;
  return (
    <span className="ml-3 grid h-12 w-4.5 flex-none place-items-center text-ink-soft">
      {Icon ? (
        <Icon aria-hidden className="size-4.5" strokeWidth={1.75} />
      ) : (
        <BlipMark className="size-4" />
      )}
    </span>
  );
}

/** Seven bars that follow my voice, or that move by themselves for Blip's. */
function Wave({ level }: { level: number | null }) {
  return (
    <span
      aria-hidden
      className={cn("wave", level === null && "talking")}
      style={{ "--level": level ?? 0.6 } as CSSProperties}
    >
      {Array.from({ length: BARS }, (_, index) => (
        <i key={index} />
      ))}
    </span>
  );
}

function Answers({
  answers,
  onAnswer,
}: {
  answers: VoiceAnswer[];
  onAnswer: (answer: VoiceAnswer) => void;
}) {
  const { t } = useTranslation("director");
  const large = answers.length <= LARGE_ANSWERS;
  return (
    <div
      role="group"
      aria-label={t("answers")}
      className={large ? "contents" : "strip"}
    >
      {answers.map((answer, index) => (
        <Button
          key={`${index} ${answer.label}`}
          variant={
            answer.tone === "main"
              ? "primary"
              : answer.tone === "danger"
                ? "danger"
                : "secondary"
          }
          className={cn(large && "flex-1")}
          onClick={() => onAnswer(answer)}
        >
          {answer.label}
        </Button>
      ))}
    </div>
  );
}

/* What the panel does to the rest of the screen ------------------------- */

/**
 * The panel takes the focus while it is open. Then it goes back to the
 * microphone, or to the field when I want to type. The bar is hidden behind the
 * panel, so this has to wait until the panel is gone.
 */
function useFocus(panel: RefObject<HTMLElement | null>, type: string) {
  const typeNext = useRef(false);

  // A button that was tapped goes away with its state, and the focus with it.
  useEffect(() => {
    if (document.activeElement === document.body)
      panel.current?.focus({ preventScroll: true });
  }, [panel, type]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => {
      // Someone else has taken the focus already.
      if (document.activeElement !== document.body) return;
      const next = document.querySelector<HTMLElement>(
        typeNext.current ? ".bar input" : ".bar .mic",
      );
      (next ?? opener)?.focus({ preventScroll: true });
    };
  }, [panel]);

  return () => {
    typeNext.current = true;
  };
}

/** Escape closes the panel, and not the card behind it. */
function useEscape(panel: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const focused = document.activeElement;
      const ours =
        focused === document.body ||
        panel.current?.contains(focused) ||
        focused?.closest("[data-map-stage]");
      if (!ours) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [panel, onClose]);
}

/** On a phone. Tells the map, its buttons and the notices what is covered. */
function useMapInsets(panel: RefObject<HTMLElement | null>) {
  const docked = useIsDocked();
  const setInsets = useSetAtom(mapInsetsAtom);
  useEffect(() => {
    const stack = panel.current?.closest<HTMLElement>(".bottom");
    if (docked || !stack) return;
    const measure = () =>
      setInsets({ left: 0, bottom: stack.offsetHeight + BOTTOM_GAP });
    const observer = new ResizeObserver(measure);
    observer.observe(stack);
    return () => {
      observer.disconnect();
      // The card of a mission may still stand on the bar.
      if (stack.querySelector(".card")) measure();
      else setInsets({ left: 0, bottom: 0 });
    };
  }, [docked, panel, setInsets]);
}
