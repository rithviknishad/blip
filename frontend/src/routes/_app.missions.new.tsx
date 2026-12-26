import { MissionCreate } from "@/components/MissionForm/MissionCreate";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/missions/new")({
  component: MissionCreate,
});
