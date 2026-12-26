import { PlaceEdit } from "@/components/Place/PlaceEdit";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/places/$placeId/edit")({
  component: PlaceEdit,
});
