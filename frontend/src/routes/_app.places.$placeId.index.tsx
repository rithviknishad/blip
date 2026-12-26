import { PlaceDetail } from "@/components/Place/PlaceDetail";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/places/$placeId/")({
  component: PlaceDetail,
});
