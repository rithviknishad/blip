import { PlacesLayout } from "@/components/Place/PlacesLayout";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/places")({
  component: PlacesLayout,
});
