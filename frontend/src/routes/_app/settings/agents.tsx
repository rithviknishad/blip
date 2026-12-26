import { AgentsSheet } from "@/components/Settings/AgentsSheet";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/agents")({
  component: AgentsSheet,
});
