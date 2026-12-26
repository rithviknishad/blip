import { LoginPage } from "@/components/Auth/LoginPage";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/_public/login")({
  validateSearch: z.object({ redirect: z.string().optional() }),
  component: LoginPage,
});
