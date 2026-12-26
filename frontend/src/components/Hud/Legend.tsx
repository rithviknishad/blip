import { hiddenKindsAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { MissionIcon } from "@/components/Common/MissionIcon";
import type { MissionKind } from "@/types/mission/mission";
import { useWorld } from "@/world/useWorld";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

/** The kinds, in the order of the legend, with their words. */
const KINDS = [
  { kind: "main", word: "main" },
  { kind: "chore", word: "chores" },
  { kind: "exploration", word: "explore" },
] as const satisfies readonly { kind: MissionKind; word: string }[];

/** Statuses that count as "still to do" in the legend. */
const LEFT = new Set(["active", "overdue", "available", "upcoming", "locked"]);

/**
 * Three kinds, how many are left, and a tap to hide one. Above the bar on a
 * phone. Fades with the rest of the HUD when nothing happens.
 */
export function Legend() {
  const { t } = useTranslation("hud");
  const world = useWorld();
  const [hidden, setHidden] = useAtom(hiddenKindsAtom);
  const picking = useAtomValue(pickingAtom);
  const insets = useAtomValue(mapInsetsAtom);

  if (picking || insets.bottom > 0) return null;
  return (
    <div
      className="legend fade"
      style={{
        position: "absolute",
        left: "calc(var(--safe-l) + 12px)",
        bottom: "calc(var(--safe-b) + 22px + var(--tap-hero) + 10px)",
        zIndex: 2,
      }}
    >
      {KINDS.map(({ kind, word }, index) => {
        const shown = !hidden.includes(kind);
        const count = world.missions.filter(
          (mission) =>
            mission.kind === kind && LEFT.has(mission.derived.status),
        ).length;
        return (
          <button
            key={kind}
            type="button"
            className="chip glass focus-ring"
            aria-pressed={shown}
            aria-label={t("left", { kind: t(word), count })}
            data-key={String(index + 1)}
            onClick={() =>
              setHidden(
                shown
                  ? [...hidden, kind]
                  : hidden.filter((hiddenKind) => hiddenKind !== kind),
              )
            }
          >
            <MissionIcon kind={kind} className="size-[30px]" />
            <span className="w">{t(word)}</span>
            <b>{count}</b>
          </button>
        );
      })}
    </div>
  );
}
