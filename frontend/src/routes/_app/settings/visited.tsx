import { VisitedSheet } from "@/map/visited/VisitedSheet";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/visited")({
  component: VisitedSheet,
});
