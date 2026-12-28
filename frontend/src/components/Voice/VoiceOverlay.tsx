/**
 * Talking to Blip. The panel takes the place of the command bar, so the map
 * stays in view and can still be moved. It only draws a state: no sound, no
 * network. Mount it as the last part of `.bottom`. Packet 2D.
 */
import { mapInsetsAtom } from "@/atoms/map";
import { BlipMark } from "@/components/Common/BlipMark";
import { heightOf } from "@/components/Hud/useReach";
import { Button } from "@/components/ui/button";
import { isLatin } from "@/components/Voice/heard";
import type { VoiceAnswer, VoiceState } from "@/components/Voice/state";
import "@/components/Voice/voice.css";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import type { TalkButton } from "@/voice/conversation/pushToTalk";
import { useSetAtom } from "jotai";
import {
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronUpIcon,
  LockIcon,
  MicIcon,
  MicOffIcon,
  Trash2Icon,
  WifiOffIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";

/** Up to this many answers are large buttons. More become a row to swipe. */
const LARGE_ANSWERS = 2;
const BARS = 7;

type OpenState = Exclude<VoiceState, { type: "closed" }>;

interface VoiceOverlayProps {
  state: VoiceState;
  /** What makes a button the microphone. */
  mic: TalkButton;
  /** That was all of it. */
  onSend: () => void;
  /** None of it is sent. */
  onCancel: () => void;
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
  mic,
  onSend,
  onCancel,
  onAnswer,
  onRetry,
  onTypeInstead,
  onInterrupt,
  onClose,
}: Omit<VoiceOverlayProps, "state"> & { state: OpenState }) {
  const { t } = useTranslation(["voice", "director", "map", "common"]);
  const panel = useRef<HTMLElement>(null);
  const lineId = useId();
  const listening = state.type === "listening" ? state : null;
  const isFree = listening?.grip === "free";
  const isHeld = listening !== null && !isFree;
  const focusFieldNext = useFocus(panel, state.type, isFree);
  useEscape(panel, listening ? onCancel : onClose);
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

  let actions: ReactNode = null;
  switch (state.type) {
    case "question":
      if (state.answers.length === 0) break;
      actions = <Answers answers={state.answers} onAnswer={onAnswer} />;
      break;
    case "error":
      // Trying again cannot help: the device has to allow it first.
      actions =
        state.code === "permission_denied" ? (
          typeInstead(true)
        ) : (
          <>
            <Button variant="primary" onClick={onRetry}>
              {t("map:retry")}
            </Button>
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
      {listening?.grip === "hold" && !listening.full && (
        <span aria-hidden className="up glass">
          <LockIcon />
          <ChevronUpIcon />
        </span>
      )}
      <div className={cn("flex", mine ? "items-end" : "items-start")}>
        {isFree ? (
          <Button
            variant="icon"
            className="size-12"
            aria-label={t("throw_away")}
            onClick={onCancel}
          >
            <Trash2Icon aria-hidden />
          </Button>
        ) : listening ? (
          <span
            aria-hidden
            className={cn("away", listening.grip === "drop" && "now")}
          >
            {listening.grip === "hold" && <ChevronLeftIcon />}
            <Trash2Icon />
          </span>
        ) : (
          <Mark type={state.type} />
        )}
        <div
          className={cn(
            "flex min-h-12 min-w-0 flex-1 flex-col justify-center py-1",
            listening ? "pl-1" : "pl-3",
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
              listening?.grip === "drop" && "opacity-50",
            )}
          >
            <span>{line}</span>
          </p>
          {listening && (
            <p className="text-sm text-ink-soft">
              {t(
                listening.full
                  ? "full"
                  : listening.grip === "free"
                    ? "tap_send"
                    : listening.grip === "drop"
                      ? "let_go_drop"
                      : "let_go",
              )}
            </p>
          )}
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
        {(isFree || state.type === "speaking") && (
          <Wave level={listening ? listening.level : null} />
        )}
        {!listening && state.type !== "speaking" && (
          <Button
            variant="icon"
            className="size-12"
            aria-label={t("common:actions.close")}
            onClick={onClose}
          >
            <XIcon aria-hidden />
          </Button>
        )}
        {isFree ? (
          // Its own button, or the click at the end of a tap on the microphone
          // would be one on "Send".
          <button
            key="send"
            type="button"
            className="send"
            aria-label={t("send")}
            onClick={onSend}
          >
            <ArrowUpIcon aria-hidden strokeWidth={2.25} />
          </button>
        ) : (
          // Where it is in the bar, so the thumb stays in its place. The same
          // button from the press to the end, because the finger is on it.
          <button
            key="mic"
            type="button"
            className={cn("mic", isHeld && "held")}
            aria-label={t("talk")}
            data-key="t"
            data-on={listening?.on || undefined}
            style={{ "--level": listening?.level ?? 0 } as CSSProperties}
            {...mic}
          >
            <MicIcon aria-hidden />
          </button>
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
      if (!state.words.trim())
        return t(
          state.type === "listening" && state.on ? "listening" : "one_moment",
        );
      return isLatin(state.words) ? state.words : t("heard_other");
    case "answer":
    case "question":
    case "speaking":
      return state.line;
    case "silent":
      return t(state.early ? "hold_longer" : "heard_nothing");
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
 * The panel takes the focus while it is open, and "Send" when it comes. Then it
 * goes back to the
 * microphone, or to the field when I want to type. The bar is hidden behind the
 * panel, so this has to wait until the panel is gone.
 */
function useFocus(
  panel: RefObject<HTMLElement | null>,
  type: string,
  isFree: boolean,
) {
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

  // Without the finger, the next thing to do is to send. One key does it.
  useEffect(() => {
    if (isFree)
      panel.current
        ?.querySelector<HTMLElement>(".send")
        ?.focus({ preventScroll: true });
  }, [panel, isFree]);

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
    const measure = () => setInsets({ left: 0, bottom: heightOf(stack) });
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
