import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { Legend } from "@/components/Hud/Legend";
import { MissionList } from "@/components/MissionList/MissionList";
import { buttonVariants } from "@/components/ui/button";
import { timeText } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { ProgressLine } from "@/progress/ProgressLine";
import { useWorld } from "@/world/useWorld";
import { Link, useLocation, useParams } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { BookMarkedIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * The docked mission list of wide screens: the day, the key and the list. It
 * steps aside while a sheet is docked on the left. Packet 1L.
 */
export function Board() {
  const { t, i18n } = useTranslation(["mission", "chapter", "settings"]);
  const world = useWorld();
  const insets = useAtomValue(mapInsetsAtom);
  const picking = useAtomValue(pickingAtom);
  const missionId = useParams({ strict: false }).missionId ?? null;
  const { pathname } = useLocation();
  const ref = useRef<HTMLElement>(null);
  // The heading is the only h1 of the page, unless a screen brings its own.
  const [nested, setNested] = useState(false);
  useLayoutEffect(() => {
    setNested(
      [...document.querySelectorAll("h1")].some(
        (heading) => !ref.current?.contains(heading),
      ),
    );
  }, [pathname]);

  // While a spot is picked the form is only out of sight: a tap on a mission
  // here would throw away what was typed.
  if (picking || insets.left > 0) return null;

  const day = world.local_now.slice(0, 10);
  const weekday = new Intl.DateTimeFormat(i18n.language, {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00Z`));
  const Heading = nested ? "h2" : "h1";

  return (
    <aside
      ref={ref}
      className="board glass"
      aria-label={t("mission:list_title")}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Heading className="disp text-lg">{t("mission:list_title")}</Heading>
          <p className="text-sm text-ink-soft">
            {weekday}, {timeText(world.local_now.slice(11), i18n.language)}
          </p>
        </div>
        <div className="-mt-2 flex">
          <Link
            to="/missions/new"
            aria-label={t("mission:new_title")}
            className={cn(buttonVariants({ variant: "icon" }), "focus-ring")}
          >
            <PlusIcon aria-hidden />
          </Link>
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
        </div>
      </div>
      <ProgressLine className="pr-3" />
      <Legend />
      <div className="scroll">
        <MissionList selectedId={missionId} />
      </div>
    </aside>
  );
}
