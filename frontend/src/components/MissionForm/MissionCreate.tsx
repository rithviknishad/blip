import { MissionForm } from "@/components/MissionForm/MissionForm";
import { HudSheet } from "@/components/ui/hud-sheet";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** The form for a new mission, as a sheet over the map. */
export function MissionCreate() {
  const { t } = useTranslation("mission");
  const navigate = useNavigate();
  const close = () => void navigate({ to: "/" });
  return (
    <main>
      <HudSheet label={t("new_title")} onClose={close} tall>
        <MissionForm
          onLeave={close}
          onSaved={(missionId) =>
            void navigate({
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
