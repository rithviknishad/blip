import { PlaceCreate } from "@/components/Place/PlaceCreate";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/places/new")({
  component: PlaceCreate,
});
