import { ChapterCreate } from "@/components/Chapter/ChapterCreate";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/chapters/new")({
  component: ChapterCreate,
});
