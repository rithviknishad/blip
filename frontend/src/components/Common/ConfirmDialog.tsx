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
  const { t } = useTranslation(["common", "place", "mission", "director"]);
  const queryClient = useQueryClient();
  const places = queryClient.getQueryData(queries.places().queryKey) ?? [];
  const missions = queryClient.getQueryData(queries.missions().queryKey) ?? [];
  const me = queryClient.getQueryData(queries.me().queryKey);

  const missionTitle = (missionId: string) =>
    missions.find(({ id }) => id === missionId)?.title ?? t("this_one");

  return ({ name, args }: ValidCommand): { ask: string; text?: string } => {
    if (name === "delete_place") {
      const place = places.find(({ id }) => id === args.place_id);
      const count = missions.filter((m) => m.place === args.place_id).length;
      return {
        ask: t("place:delete_ask", { name: place?.name ?? t("this_one") }),
        text: count > 0 ? t("place:delete_body_used", { count }) : undefined,
      };
    }
    const title = missionTitle("mission_id" in args ? args.mission_id : "");
    if (name === "delete_mission")
      return { ask: t("mission:delete_ask", { title }) };
    return {
      ask: t("change_mission", { title }),
      text:
        name === "update_mission"
          ? changeText(args, {
              place: (id) =>
                places.find((place) => place.id === id)?.name ?? t("this_one"),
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
  const deletes = commands.some(({ name }) => name.startsWith("delete_"));
  const single = commands.length === 1 && first ? wordingOf(first) : null;

  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => !open && answer(false)}
    >
      <AlertDialogContent>
        <AlertDialogTitle>
          {single?.ask ??
            t("director:confirm_many", { count: commands.length })}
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
            {t(single ? "mission:delete" : "director:confirm_many_yes")}
          </Button>
          <AlertDialogCancel>
            {t(single ? "mission:keep" : "director:confirm_no")}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
