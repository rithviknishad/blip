import { requireAnonymous } from "@/lib/router/auth";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_public")({
  beforeLoad: ({ search }) => requireAnonymous({ search }),
});
