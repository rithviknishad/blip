import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { MissionList } from "@/components/MissionList/MissionList";
import { buttonVariants } from "@/components/ui/button";
import {
  HudSheet,
  SheetBody,
  SheetFooter,
  SheetHeader,
} from "@/components/ui/hud-sheet";
import { cn } from "@/lib/utils";
import { ProgressLine } from "@/progress/ProgressLine";
import { Link, useNavigate } from "@tanstack/react-router";
import { BookMarkedIcon, SettingsIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** All missions, as a sheet on phones. Packet 1G. */
export function MissionListSheet() {
  const { t } = useTranslation(["mission", "chapter", "settings"]);
  const navigate = useNavigate();
  const close = () => void navigate({ to: "/" });

  return (
    <main>
      <HudSheet label={t("mission:list_title")} onClose={close} tall>
        <SheetHeader title={t("mission:list_title")}>
          <Link
            to="/chapters"
            aria-label={t("chapter:list_title")}
            className={cn(buttonVariants({ variant: "icon" }), "focus-ring")}
          >
            <BookMarkedIcon aria-hidden />
          </Link>
          <Link
            to="/settings"
            aria-label={t("settings:title")}
            className={cn(buttonVariants({ variant: "icon" }), "focus-ring")}
          >
            <SettingsIcon aria-hidden />
          </Link>
        </SheetHeader>
        <SheetBody>
          <ConnectionNote />
          <ProgressLine />
          <MissionList selectedId={null} />
        </SheetBody>
        <SheetFooter>
          <Link
            to="/missions/new"
            className={cn(buttonVariants({ variant: "primary" }), "focus-ring")}
          >
            {t("mission:new_title")}
          </Link>
        </SheetFooter>
      </HudSheet>
    </main>
  );
}
