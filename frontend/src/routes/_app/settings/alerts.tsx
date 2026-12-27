import { AlertsSheet } from "@/alerts/AlertsSheet";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/alerts")({
  component: AlertsSheet,
});
