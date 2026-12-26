import { SettingsSheet } from "@/components/Settings/SettingsSheet";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/")({
  component: SettingsSheet,
});
