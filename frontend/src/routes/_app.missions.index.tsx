import { MissionListSheet } from "@/components/MissionList/MissionListSheet";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/missions/")({
  component: MissionListSheet,
});
