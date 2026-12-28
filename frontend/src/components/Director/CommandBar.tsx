/**
 * "Tell me what to do": the largest control on the map. Words go to the
 * director; answers to its questions and suggestions sit above the bar. The
 * layout places and lifts this part (AppLayout). Packet 1K.
 */
import type { Answer } from "@/ai/director";
import { AskNearby } from "@/ai/side-missions/AskNearby";
import { barTextAtom } from "@/atoms/hud";
import { useConnectionLine } from "@/components/Common/ConnectionNote";
import {
  firstOfNextMonth,
  useAiMode,
  useDirector,
  usesWords,
} from "@/components/Director/useDirector";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { useTalkButton } from "@/voice/conversation/pushToTalk";
import { useWorld } from "@/world/useWorld";
import { Link } from "@tanstack/react-router";
import { useStore } from "jotai";
import { ArrowUpIcon, MicIcon, XIcon } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";

const SUGGESTIONS = 3;
/** As high as any other target, without making the line higher. */
const INLINE_LINK =
  "-my-3.5 mr-2 inline-flex min-h-12 items-center rounded-sm underline underline-offset-4 focus-ring";

interface CommandBarProps {
  /** A sheet is open. It says itself why nothing can be saved. */
  inSheet?: boolean;
}

export function CommandBar({ inSheet = false }: CommandBarProps) {
  const { t } = useTranslation(["director", "hud", "voice", "common"]);
  const world = useWorld();
  const store = useStore();
  const { state, ask, answer, reset } = useDirector();
  const { mode, enabled } = useAiMode();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mic = useRef<HTMLButtonElement>(null);
  // Without a voice, the microphone opens the field.
  const talkButton = useTalkButton(() => input.current?.focus());
  const docked = useIsDocked();
  const thinking = state.phase === "thinking";

  // A suggestion or an example fills the field and takes the focus. It does not send.
  useEffect(
    () =>
      store.sub(barTextAtom, () => {
        const next = store.get(barTextAtom);
        if (next === null) return;
        store.set(barTextAtom, null);
        setText(next);
        input.current?.focus();
      }),
    [store],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const words = text.trim();
    if (!enabled || !words || thinking) return;
    // On a phone the keyboard goes, or it would lie over what comes back: the new
    // markers, a card, the answers.
    if (!docked) input.current?.blur();
    void ask(words).then((outcome) => {
      // Only the words that were sent go. Words typed meanwhile stay.
      if (usesWords(outcome))
        setText((current) => (current === words ? "" : current));
    });
  };

  // The button that was tapped goes away, so the focus needs a place in the bar.
  // The field would open the keyboard of a phone. The microphone does not.
  const focusBar = () => (docked ? input : mic).current?.focus();

  const close = () => {
    reset();
    setText("");
    focusBar();
  };

  const tap = (item: Answer) => {
    void answer(item.tap);
    focusBar();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" && state.phase === "question") close();
  };

  const roster = world.missions.find(
    ({ recurrence }) => recurrence.type === "roster",
  );
  const suggestions = [
    t("director:try_now"),
    t("director:try_add"),
    ...(roster ? [t("director:try_week", { title: roster.title })] : []),
  ].slice(0, SUGGESTIONS);

  // Answers stay in place while Blip thinks, disabled, so the choice is not lost.
  const question = state.phase !== "idle" && state.answers.length > 0;
  const showSuggestions = focused && text === "" && !question;

  const offLine = {
    off_by_you: t("director:off_by_you"),
    off: t("director:off"),
    limit: t("director:limit", { date: firstOfNextMonth(world.local_now) }),
  } as const;
  const connection = useConnectionLine(t("common:connection.no_answers"));
  const connected = mode !== "offline" && mode !== "unreachable";
  const aiOff = connected && mode !== "on" ? offLine[mode] : null;
  // While a sheet is open beside the map, the sheet already says it: one notice, never two.
  const line = inSheet ? "" : [connection, aiOff].filter(Boolean).join(" ");

  // Focus that moves inside the bar keeps the suggestions, so Tab and VoiceOver can reach them.
  const leaveBar = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null))
      setFocused(false);
  };

  return (
    <div className="contents" onBlur={leaveBar}>
      {(question || showSuggestions) && (
        <div
          className="tries"
          role="group"
          aria-label={
            question ? t("director:answers") : t("director:suggestions")
          }
        >
          {question
            ? state.answers.map((item, index) => (
                <button
                  type="button"
                  className="glass"
                  key={`${index}-${item.label}`}
                  disabled={thinking}
                  onClick={() => tap(item)}
                >
                  {item.label}
                </button>
              ))
            : suggestions.map((label) => (
                <button
                  type="button"
                  className="glass"
                  key={label}
                  // Keeps the focus in the field, so the tap is not lost to the blur.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setText(label);
                    input.current?.focus();
                  }}
                >
                  {label}
                </button>
              ))}
          {question && (
            <button
              type="button"
              className="glass min-h-12 min-w-12 shrink-0 place-items-center"
              aria-label={t("common:actions.close")}
              onClick={close}
            >
              <XIcon aria-hidden />
            </button>
          )}
        </div>
      )}
      {line && (
        <p
          className={cn(
            // On a phone, the map's buttons keep their place beside it.
            "glass px-3.5 py-2.5 text-pretty text-ink-soft max-lg:mr-14.5 max-lg:justify-self-start",
            !connected && "text-warn",
          )}
          role="status"
        >
          {line}
          {/* Without Blip, the form still works, also without a connection. */}
          {!enabled && (
            <>
              {" "}
              <Link to="/missions/new" className={INLINE_LINK}>
                {t("director:add_by_form")}
              </Link>{" "}
              <AskNearby className={INLINE_LINK} />
            </>
          )}
        </p>
      )}
      <form className="bar glass" onSubmit={submit}>
        <label className={cn("say", text && "has")}>
          <input
            ref={input}
            aria-label={t("director:bar_label")}
            placeholder={t("director:bar_label")}
            enterKeyHint="send"
            maxLength={2000}
            autoComplete="off"
            data-key="/"
            value={text}
            disabled={!enabled}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
          />
          <button
            type="submit"
            className="send disabled:opacity-50"
            aria-label={t("director:send")}
            disabled={!enabled || thinking}
          >
            <ArrowUpIcon aria-hidden />
          </button>
        </label>
        <button
          ref={mic}
          type="button"
          className="mic disabled:bg-hud-raised disabled:bg-none disabled:text-ink-soft disabled:shadow-none"
          aria-label={t("voice:talk")}
          data-key="t"
          disabled={!enabled}
          {...talkButton}
        >
          <MicIcon aria-hidden />
        </button>
      </form>
    </div>
  );
}
