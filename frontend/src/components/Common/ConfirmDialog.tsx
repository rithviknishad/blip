import { confirmAtom } from "@/atoms/confirm";
import type { ValidCommand } from "@/commands";
import { changeText } from "@/components/Common/changeText";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { dateInTimezone, minuteOfDay } from "@/lib/dates";
import { queries } from "@/Utils/request/queries";
import { useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Now, as the user's clock says it. */
function localNow(timezone = "UTC") {
  const now = new Date();
  const minutes = minuteOfDay(now, timezone);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${dateInTimezone(now, timezone)}T${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** What the dialog says about one command, from data that is already loaded. */
function useWording() {
  const { t } = useTranslation([
    "common",
    "place",
    "mission",
    "director",
    "area",
    "chapter",
  ]);
  const queryClient = useQueryClient();
  const places = queryClient.getQueryData(queries.places().queryKey) ?? [];
  const missions = queryClient.getQueryData(queries.missions().queryKey) ?? [];
  const chapters = queryClient.getQueryData(queries.chapters().queryKey) ?? [];
  const areas = queryClient.getQueryData(queries.areas().queryKey) ?? [];
  const me = queryClient.getQueryData(queries.me().queryKey);

  const missionTitle = (missionId: string) =>
    missions.find(({ id }) => id === missionId)?.title ?? t("this_one");

  const chapterTitle = (chapterId: string) =>
    chapters.find(({ id }) => id === chapterId)?.title ?? t("this_one");

  /** `yes` is the word on the button, when it is not "Delete". */
  return ({
    name,
    args,
  }: ValidCommand): { ask: string; text?: string; yes?: string } => {
    if (name === "remove_area" || name === "set_home_area") {
      const saved = areas.find(({ id }) => id === args.area_id)?.name;
      const which = { name: args.area_name || saved || t("area:unnamed") };
      const does = name === "remove_area" ? "remove" : "home";
      return {
        ask: t(`area:${does}_ask`, which),
        text: t(`area:${does}_body`),
        yes: t(`area:${does}_yes`),
      };
    }
    if (name === "unlock_area") {
      const place = places.find(({ id }) => id === args.place_id);
      const which = args.place_name ?? place?.name;
      return {
        ask: which ? t("area:unlock_named", { name: which }) : t("area:unlock"),
      };
    }
    if (name === "delete_place") {
      const place = places.find(({ id }) => id === args.place_id);
      const count = missions.filter((m) => m.place === args.place_id).length;
      return {
        ask: t("place:delete_ask", { name: place?.name ?? t("this_one") }),
        text: count > 0 ? t("place:delete_body_used", { count }) : undefined,
      };
    }
    if (name === "create_chapter")
      return { ask: t("chapter:confirm_create", { title: args.title }) };
    if (name === "tick_items")
      return {
        ask: t(
          args.ticked ? "chapter:confirm_tick" : "chapter:confirm_untick",
          {
            items: args.items.join(", "),
          },
        ),
      };
    if (name === "update_chapter")
      return {
        ask: t("chapter:confirm_change", {
          title: chapterTitle(args.chapter_id),
        }),
      };
    if (name === "move_chapter") {
      const way = args.days > 0 ? "later" : "earlier";
      return {
        ask: t("chapter:move_ask", { title: chapterTitle(args.chapter_id) }),
        text: t(`chapter:move_${way}`, { count: Math.abs(args.days) }),
        yes: t("chapter:move_yes"),
      };
    }
    if (name === "delete_chapter")
      return {
        ask: t("chapter:delete_ask", { title: chapterTitle(args.chapter_id) }),
        text: t(
          args.with_missions
            ? "chapter:delete_body_all"
            : "chapter:delete_body",
        ),
        yes: t("chapter:delete_yes"),
      };
    if (name === "create_mission")
      return { ask: t("director:confirm_add", { title: args.title }) };
    if (name === "save_place")
      return {
        ask: t("director:confirm_save_place", {
          name:
            args.name ??
            places.find(({ id }) => id === args.place_id)?.name ??
            t("this_one"),
        }),
      };
    if (name === "undo") return { ask: t("director:confirm_undo") };
    const title = missionTitle(("mission_id" in args && args.mission_id) || "");
    if (name === "delete_mission")
      return { ask: t("mission:delete_ask", { title }) };
    if (name === "skip") return { ask: t("director:confirm_skip", { title }) };
    if (name === "complete")
      return { ask: t("director:confirm_complete", { title }) };
    if (name === "start_navigation")
      return { ask: t("director:confirm_start", { title }) };
    if (name === "set_days")
      return {
        ask: t("change_mission", { title }),
        text: t("director:confirm_days", { count: args.days.length }),
      };
    return {
      ask: t("change_mission", { title }),
      text:
        name === "update_mission"
          ? changeText(args, {
              place: (id) =>
                places.find((place) => place.id === id)?.name ?? t("this_one"),
              chapter: chapterTitle,
              mission: missionTitle,
              now: localNow(me?.timezone),
            })
          : undefined,
    };
  };
}

/**
 * Asks for a yes when the dispatcher needs one. Mounted once, in App. Text
 * comes from the commands themselves, never from the AI.
 */
export function ConfirmDialog() {
  const { t } = useTranslation(["common", "place", "mission", "director"]);
  const wordingOf = useWording();
  const request = useAtomValue(confirmAtom);
  // Keeps the text while the dialog fades out.
  const [shown, setShown] = useState(request);
  if (request && request !== shown) setShown(request);
  if (!shown) return null;

  const { commands, answer } = shown;
  const [first] = commands;
  const deletes = commands.some(({ name }) => /^(delete|remove)_/.test(name));
  // A plan can hold more than missions, such as a new place.
  const mixed = commands.some(
    ({ name }) =>
      !["update_mission", "set_days", "delete_mission"].includes(name),
  );
  const single = commands.length === 1 && first ? wordingOf(first) : null;

  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => !open && answer(false)}
    >
      <AlertDialogContent>
        <AlertDialogTitle>
          {single?.ask ??
            t(mixed ? "director:confirm_changes" : "director:confirm_many", {
              count: commands.length,
            })}
        </AlertDialogTitle>
        {single ? (
          <AlertDialogDescription>
            {single.text ?? t("mission:delete_body")}
          </AlertDialogDescription>
        ) : (
          <AlertDialogDescription render={<ul />} className="grid gap-2.5">
            {commands.map((command, index) => {
              const { ask, text } = wordingOf(command);
              return (
                <li key={index}>
                  <span className="block font-semibold text-ink">{ask}</span>
                  {text}
                </li>
              );
            })}
          </AlertDialogDescription>
        )}
        <AlertDialogFooter>
          <Button
            variant={deletes ? "danger" : "primary"}
            onClick={() => answer(true)}
          >
            {single?.yes ??
              t(
                single
                  ? "mission:delete"
                  : mixed
                    ? "director:confirm_changes_yes"
                    : "director:confirm_many_yes",
              )}
          </Button>
          <AlertDialogCancel>
            {t(single ? "mission:keep" : "director:confirm_no")}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
