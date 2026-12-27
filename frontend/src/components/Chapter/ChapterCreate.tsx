import { ChapterForm } from "@/components/Chapter/ChapterForm";
import { HudSheet } from "@/components/ui/hud-sheet";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** The form for a new chapter, as a sheet over the map. */
export function ChapterCreate() {
  const { t } = useTranslation("chapter");
  const navigate = useNavigate();
  return (
    <main>
      <HudSheet
        label={t("new")}
        onClose={() => void navigate({ to: "/" })}
        tall
      >
        <ChapterForm
          onLeave={() => void navigate({ to: "/chapters" })}
          onSaved={(chapterId) =>
            void navigate({
              to: "/chapters/$chapterId",
              params: { chapterId },
              replace: true,
            })
          }
        />
      </HudSheet>
    </main>
  );
}
