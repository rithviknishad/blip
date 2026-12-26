import { useMissionActions } from "@/components/MissionCard/useMissionActions";
import type { World, WorldMission } from "@/world/types";
import { useEffect, useEffectEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/**
 * Longer than other notices, because the phone is often not in view at that
 * moment. Not for ever: on a phone it stands on the buttons of the map. The time
 * stops while the page is hidden.
 */
export const NOTICE_MS = 20_000;

/**
 * "You're at the gallery. Done with it?", once. Draws nothing itself, and is
 * taken away when it is unmounted. "Done" does what it does on the card.
 */
export function ArrivalNotice({
  mission,
  world,
  named,
  onGone,
}: {
  mission: WorldMission;
  world: World;
  /** Says which mission is meant, when several are at this place. */
  named: boolean;
  /** Its time is over, or the user has swiped it away. */
  onGone: () => void;
}) {
  const { t } = useTranslation("mission");
  const { complete, busy } = useMissionActions(mission, world);
  const done = useEffectEvent(() => {
    if (!busy) void complete();
  });
  const gone = useEffectEvent(onGone);

  const place = mission.place_read?.name ?? "";
  const description = named ? mission.title : undefined;
  useEffect(() => {
    let mounted = true;
    const onEnd = () => {
      if (mounted) gone();
    };
    const notice = toast(t("arrived_prompt", { place }), {
      description,
      duration: NOTICE_MS,
      onAutoClose: onEnd,
      onDismiss: onEnd,
      action: {
        label: t("done"),
        onClick: (event) => {
          // It stays until the mission is done, so a failure can be tried again.
          event.preventDefault();
          done();
        },
      },
    });
    return () => {
      mounted = false;
      toast.dismiss(notice);
    };
  }, [t, place, description]);

  return null;
}
