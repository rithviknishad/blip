/**
 * What Blip says is next, or what it just answered. It is the first of these
 * that applies: the director's line, the director thinking, the brief, the
 * plain line from the engine, or a loading note. Packet 1K.
 */
import { plainLine } from "@/ai/plainLine";
import { BlipMark } from "@/components/Common/BlipMark";
import { useBrief } from "@/components/Director/useBrief";
import {
  lineShownAtAtom,
  useDirector,
} from "@/components/Director/useDirector";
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

  let text: string;
  if (lineLive && state.line) text = state.line;
  else if (state.phase === "thinking") text = `${t("thinking")}…`;
  else if (!world.ready) text = t("brief_loading");
  else if (world.missions.length === 0) return null;
  else if (brief) text = `${brief.headline} ${brief.reason}`;
  else text = plainLine(world);

  return (
    <p
      className="brief glass m-0 max-h-[5.4em] overflow-y-auto"
      aria-live="polite"
    >
      <BlipMark />
      <span>{text}</span>
    </p>
  );
}
