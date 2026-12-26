import { PlaceSearch } from "@/components/Place/PlaceSearch";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/places/search")({
  component: PlaceSearch,
});
