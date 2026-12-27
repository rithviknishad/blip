import { MissionCreate } from "@/components/MissionForm/MissionCreate";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/_app/missions/new")({
  /** The chapter that the mission is for, when the form was opened from there. */
  validateSearch: z.object({ chapter: z.uuid().optional().catch(undefined) }),
  component: MissionCreate,
});
