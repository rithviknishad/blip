import { MissionEdit } from "@/components/MissionForm/MissionEdit";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/missions/$missionId/edit")({
  component: MissionEdit,
});
