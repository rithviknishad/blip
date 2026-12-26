/**
 * "Change 3 missions?": a whole plan, to accept or refuse in one tap. Every
 * line comes from the engine, never from the AI. Packet 2C.
 */
import { planAtom } from "@/ai/replan/confirmPlan";
import { countChanged, type Effect } from "@/ai/replan/effects";
import "@/ai/replan/replan.css";
import { cardSlotAtom } from "@/atoms/hud";
import { mapInsetsAtom } from "@/atoms/map";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { Button } from "@/components/ui/button";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { useAtomValue, useSetAtom } from "jotai";
import { ArrowRightIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

/** The gap between the command bar and the bottom of a phone screen. */
const BOTTOM_GAP = 18;
/** More changes than this may not fit, so the list can be scrolled by key. */
const FIT = 4;

/** Each mission once, with everything that changes for it. */
function byMission(effects: readonly Effect[]) {
  const rows = new Map<string, Effect[]>();
  for (const effect of effects)
    rows.set(effect.mission_id, [
      ...(rows.get(effect.mission_id) ?? []),
      effect,
    ]);
  return [...rows.entries()];
}

interface ReplanCardProps {
  effects: readonly Effect[];
  onAnswer: (yes: boolean) => void;
}

export function ReplanCard({ effects, onAnswer }: ReplanCardProps) {
  const { t } = useTranslation("director");
  const title = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  // Takes the focus, and gives it back when the question is answered.
  useEffect(() => {
    const before = document.activeElement;
    title.current?.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === document.body)
        (before as HTMLElement | null)?.focus({ preventScroll: true });
    };
  }, []);

  // Before the card or the sheet behind it, which close on the same key.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.activeElement?.closest("[role=alertdialog]")) return;
      event.preventDefault();
      onAnswer(false);
    };
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [onAnswer]);

  return (
    <section
      aria-labelledby={titleId}
      className="replan card glass flex flex-col overflow-hidden"
    >
      <h2
        ref={title}
        id={titleId}
        tabIndex={-1}
        className="disp shrink-0 outline-none"
      >
        {t("confirm_many", { count: countChanged(effects) })}
      </h2>
      <ul
        className="mt-1.5 grid min-h-0 gap-0.5 overflow-y-auto"
        tabIndex={effects.length > FIT ? 0 : undefined}
        aria-labelledby={titleId}
      >
        {byMission(effects).map(([id, changes]) => (
          <Row key={id} changes={changes} />
        ))}
      </ul>
      <div className="acts shrink-0">
        <Button variant="primary" onClick={() => onAnswer(true)}>
          {t("confirm_many_yes")}
        </Button>
        <Button onClick={() => onAnswer(false)}>{t("confirm_no")}</Button>
      </div>
    </section>
  );
}

function Row({ changes }: { changes: Effect[] }) {
  const { t } = useTranslation("director");
  const [{ kind, title }] = changes;
  return (
    <li className="flex gap-2.5 py-1.5">
      <MissionIcon kind={kind} title={title} className="mt-0.5 size-8" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="text-md leading-snug font-[550] wrap-anywhere">{title}</p>
        {changes.map(({ before, after, problem }, index) => (
          <div key={index} className="not-first:mt-0.5">
            <p className="flex flex-wrap items-center gap-x-1.5 tabular-nums">
              {before !== after && (
                <del className="inline-block text-ink-faint first-letter:uppercase">
                  {before}
                </del>
              )}
              <span className="flex items-center gap-1.5">
                {before !== after && (
                  <ArrowRightIcon
                    aria-hidden
                    className="size-3.5 flex-none text-ink-faint"
                  />
                )}
                <ins className="inline-block no-underline first-letter:uppercase">
                  {after}
                </ins>
              </span>
            </p>
            {problem && (
              <p className="flex items-center gap-1.5 text-warn">
                <TriangleAlertIcon aria-hidden className="size-3.5 flex-none" />
                {t(`problem_${problem}`)}
              </p>
            )}
          </div>
        ))}
      </div>
    </li>
  );
}

/** On a phone. Tells the map how much of it the card and the bar cover. */
function OnTheBar({
  slot,
  children,
}: {
  slot: HTMLElement;
  children: ReactNode;
}) {
  const setInsets = useSetAtom(mapInsetsAtom);
  useEffect(() => {
    const stack = slot.parentElement;
    if (!stack) return;
    const observer = new ResizeObserver(() =>
      setInsets({ left: 0, bottom: stack.offsetHeight + BOTTOM_GAP }),
    );
    observer.observe(stack);
    return () => {
      observer.disconnect();
      setInsets({ left: 0, bottom: 0 });
    };
  }, [slot, setInsets]);
  return createPortal(children, slot);
}

/**
 * Shows the plan that waits for an answer. Mounted once, beside the screens. On
 * a phone it stands on the command bar, where the card of a mission stands.
 */
export function OpenPlanCard() {
  const plan = useAtomValue(planAtom);
  const slot = useAtomValue(cardSlotAtom);
  const docked = useIsDocked();
  if (!plan) return null;
  const card = <ReplanCard effects={plan.effects} onAnswer={plan.answer} />;
  if (docked) return card;
  return slot && <OnTheBar slot={slot}>{card}</OnTheBar>;
}
