import { AreasSheet } from "@/components/Area/AreasSheet";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/areas")({
  component: AreasSheet,
});
