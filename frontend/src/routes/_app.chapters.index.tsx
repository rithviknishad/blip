import { ChapterList } from "@/components/Chapter/ChapterList";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/chapters/")({
  component: ChapterList,
});
