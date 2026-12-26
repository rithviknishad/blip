import { AppLayout } from "@/components/Hud/AppLayout";
import { requireUser } from "@/lib/router/auth";
import { createFileRoute } from "@tanstack/react-router";

/** Everything that needs a signed-in user. */
export const Route = createFileRoute("/_app")({
  beforeLoad: requireUser,
  component: AppLayout,
});
