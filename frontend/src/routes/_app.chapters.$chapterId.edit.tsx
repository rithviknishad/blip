import { ChapterEdit } from "@/components/Chapter/ChapterEdit";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/chapters/$chapterId/edit")({
  component: ChapterEdit,
});
