/**
 * What Blip says is next, or what it just answered. It is the first of these
 * that applies: the director's line, the director thinking, the brief, or the
 * plain line from the engine. Nothing is shown while the day loads or when
 * there are no missions. The live region is always there, so its text is
 * announced when it changes. Packet 1K.
 */
import { plainLine } from "@/ai/plainLine";
import { plainNext } from "@/ai/plainNext";
import { planAtom } from "@/ai/replan/confirmPlan";
import { confirmAtom } from "@/atoms/confirm";
import { BlipMark } from "@/components/Common/BlipMark";
import { useBrief } from "@/components/Director/useBrief";
import {
  lineShownAtAtom,
  useDirector,
} from "@/components/Director/useDirector";
import { cn } from "@/lib/utils";
import { useWorld } from "@/world/useWorld";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const LINE_MS = 60_000;

export function Brief() {
  const { t } = useTranslation("director");
  const world = useWorld();
  const { state } = useDirector();
  const shownAt = useAtomValue(lineShownAtAtom);
  const brief = useBrief();
  const plan = useAtomValue(planAtom);
  const question = useAtomValue(confirmAtom);
  const isAsking = plan !== null || question !== null;
  // The clock, as last looked at. A timer looks again when the line is due to leave.
  const [now, setNow] = useState(() => Date.now());

  // The director's line leaves the brief 60 seconds after it came.
  useEffect(() => {
    if (shownAt === null) return;
    const id = setTimeout(
      () => setNow(Date.now()),
      shownAt + LINE_MS - Date.now(),
    );
    return () => clearTimeout(id);
  }, [shownAt]);

  const lineLive =
    state.line !== null &&
    (state.phase === "question" ||
      (shownAt !== null && now - shownAt < LINE_MS));

  let text: string | null = null;
  // The objective right above says the same, so this line is only read out.
  let repeats = false;
  if (lineLive && state.line) text = state.line;
  // The question that waits for a yes has a card or a dialog of its own.
  else if (state.phase === "thinking")
    text = isAsking ? null : `${t("thinking")}…`;
  else if (!world.ready || world.missions.length === 0) text = null;
  else if (brief) text = `${brief.headline} ${brief.reason}`;
  else {
    text = plainLine(world);
    repeats = plainNext(world) !== null;
  }

  return (
    <div aria-live="polite">
      {text !== null && (
        <p
          className={cn(
            "brief",
            repeats ? "sr" : "max-h-[calc(8.4em+20px)] overflow-y-auto",
          )}
        >
          <BlipMark />
          <span>{text}</span>
        </p>
      )}
    </div>
  );
}
