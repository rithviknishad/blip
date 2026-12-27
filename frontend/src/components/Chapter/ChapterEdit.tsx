import { ChapterForm } from "@/components/Chapter/ChapterForm";
import { WithChapter } from "@/components/Chapter/WithChapter";
import { HudSheet } from "@/components/ui/hud-sheet";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** The form for a saved chapter, as a sheet over the map. */
export function ChapterEdit() {
  const { t } = useTranslation("chapter");
  const { chapterId } = useParams({ from: "/_app/chapters/$chapterId/edit" });
  const navigate = useNavigate();
  const toChapter = () =>
    void navigate({
      to: "/chapters/$chapterId",
      params: { chapterId },
      replace: true,
    });
  return (
    <main>
      <HudSheet label={t("edit_title")} onClose={toChapter} tall>
        <WithChapter chapterId={chapterId} onBack={toChapter}>
          {(chapter, world) => (
            <ChapterForm
              key={chapter.id}
              chapter={chapter}
              hasMissions={world.missions.some(
                (mission) => mission.chapter === chapterId,
              )}
              onSaved={toChapter}
              onLeave={toChapter}
            />
          )}
        </WithChapter>
      </HudSheet>
    </main>
  );
}
