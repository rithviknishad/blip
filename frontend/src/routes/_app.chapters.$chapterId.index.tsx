import { ChapterSheet } from "@/components/Chapter/ChapterSheet";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/chapters/$chapterId/")({
  component: ChapterSheet,
});
