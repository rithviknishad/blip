import { PlaceList } from "@/components/Place/PlaceList";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/places/")({ component: PlaceList });
