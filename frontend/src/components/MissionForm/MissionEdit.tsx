import { MissionForm } from "@/components/MissionForm/MissionForm";
import { WithMission } from "@/components/MissionForm/WithMission";
import { HudSheet } from "@/components/ui/hud-sheet";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** The form for a saved mission, as a sheet over the map. */
export function MissionEdit() {
  const { t } = useTranslation("mission");
  const { missionId } = useParams({ from: "/_app/missions/$missionId/edit" });
  const navigate = useNavigate();
  const toCard = () =>
    void navigate({
      to: "/missions/$missionId",
      params: { missionId },
      replace: true,
    });
  return (
    <main>
      <HudSheet label={t("edit_title")} onClose={toCard} tall>
        <WithMission missionId={missionId} onBack={toCard}>
          {(mission) => (
            <MissionForm
              key={mission.id}
              mission={mission}
              onSaved={toCard}
              onLeave={toCard}
            />
          )}
        </WithMission>
      </HudSheet>
    </main>
  );
}
