import { MissionForm } from "@/components/MissionForm/MissionForm";
import { HudSheet } from "@/components/ui/hud-sheet";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** The form for a new mission, as a sheet over the map. */
export function MissionCreate() {
  const { t } = useTranslation("mission");
  const navigate = useNavigate();
  const { chapter } = useSearch({ from: "/_app/missions/new" });
  const close = () => void navigate({ to: "/" });
  // From a chapter it goes back there, because a trip has more than one mission.
  const toChapter = (chapterId: string) =>
    void navigate({
      to: "/chapters/$chapterId",
      params: { chapterId },
      replace: true,
    });
  return (
    <main>
      <HudSheet label={t("new_title")} onClose={close} tall>
        <MissionForm
          chapterId={chapter}
          onLeave={chapter ? () => toChapter(chapter) : close}
          onSaved={(missionId) =>
            chapter
              ? toChapter(chapter)
              : void navigate({
                  to: "/missions/$missionId",
                  params: { missionId },
                  replace: true,
                })
          }
        />
      </HudSheet>
    </main>
  );
}
