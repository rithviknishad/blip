/**
 * "Tell me what to do": the largest control on the map. Words go to the
 * director; answers to its questions and suggestions sit above the bar. The
 * layout places and lifts this part (AppLayout). Packet 1K.
 */
import { barTextAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import {
  firstOfNextMonth,
  useAiMode,
  useDirector,
  usesWords,
} from "@/components/Director/useDirector";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { useWorld } from "@/world/useWorld";
import { Link } from "@tanstack/react-router";
import { useAtomValue, useStore } from "jotai";
import { MicIcon, SendIcon, XIcon } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";

const SUGGESTIONS = 3;

export function CommandBar() {
  const { t } = useTranslation(["director", "hud", "voice", "common"]);
  const world = useWorld();
  const docked = useIsDocked();
  const picking = useAtomValue(pickingAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const store = useStore();
  const { state, ask, answer, reset } = useDirector();
  const { mode, enabled } = useAiMode();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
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

  if (picking || (!docked && insets.bottom > 0)) return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const words = text.trim();
    if (!enabled || !words || thinking) return;
    void ask(words).then((outcome) => {
      if (usesWords(outcome)) setText("");
    });
  };

  const close = () => {
    reset();
    setText("");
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

  const question = state.phase === "question";
  const showSuggestions = focused && text === "" && !question;

  const offLine = {
    off_by_you: t("director:off_by_you"),
    off: t("director:off"),
    limit: t("director:limit", { date: firstOfNextMonth(world.local_now) }),
    offline: t("hud:offline"),
    unreachable: t("hud:server_unreachable"),
  } as const;
  // While a sheet is open beside the map, the sheet already says it: one notice, never two.
  const showOffLine = mode !== "on" && insets.left === 0;

  return (
    <>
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
                  onClick={() => void answer(item.tap)}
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
      {showOffLine && (
        <p className="glass m-0 px-3.5 py-2.5" role="status">
          {offLine[mode]}{" "}
          <Link to="/missions/new">{t("director:add_by_form")}</Link>
        </p>
      )}
      <form className="bar" onSubmit={submit}>
        <label className={cn("say glass", text && "has")}>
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
            onBlur={() => setFocused(false)}
          />
          <button
            type="submit"
            className="send"
            aria-label={t("director:send")}
            disabled={!enabled || thinking}
          >
            <SendIcon aria-hidden />
          </button>
        </label>
        <button
          type="button"
          className="mic"
          aria-label={t("voice:talk")}
          disabled={!enabled}
          onClick={() => input.current?.focus()}
        >
          <MicIcon aria-hidden />
        </button>
      </form>
    </>
  );
}
