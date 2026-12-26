import { MissionCard } from "@/components/MissionCard/MissionCard";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/missions/$missionId/")({
  component: MissionCard,
});
