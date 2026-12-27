/**
 * One small pill above the command bar, for everything about areas: what is in
 * view can be unlocked, is on its way, is open now, or failed. And, when there
 * is nothing to say about the ground, one thing about this device: whether to
 * keep a big area, or that the browser deleted some. Packet 3J.
 */
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { dispatch, type CommandError } from "@/commands";
import { areaGroups } from "@/commands/areas";
import { wanted } from "@/components/Area/auto/memory";
import { useAutoAreas } from "@/components/Area/auto/useAutoAreas";
import { cityOf, worldCities } from "@/components/Area/cities";
import { keepOnDevice } from "@/components/Area/keepOnDevice";
import { sayAbout } from "@/components/Area/sight";
import { sizeText } from "@/components/Area/size";
import {
  keepNoticesAtom,
  sizeOf,
  useKeptAreas,
  type KeepNotice,
} from "@/components/Area/useKeptAreas";
import { useOpening } from "@/components/Area/useOpening";
import { useOldCity, useSight } from "@/components/Area/useSight";
import { Button } from "@/components/ui/button";
import { commandErrorText } from "@/lib/commandErrors";
import { cn } from "@/lib/utils";
import { play } from "@/sound/play";
import type { AreaRead, Cell } from "@/types/area/area";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { isTalkingAtom } from "@/voice/conversation/voiceAtom";
import { useQuery } from "@tanstack/react-query";
import { useAtom, useAtomValue } from "jotai";
import { LockOpenIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSonner } from "sonner";

/** The part of the screen that the map buttons leave free on a phone. */
const PLACE =
  "glass max-w-[calc(100%-54px)] justify-self-start rounded-lg text-left group-has-[.tries]/bottom:hidden group-has-[input:focus]/bottom:max-lg:hidden lg:max-w-full lg:justify-self-center";

export function AreaPill() {
  const { t } = useTranslation(["area", "map"]);
  useKeptAreas();
  const sight = useSight();
  const { data: areas } = useQuery(queries.areas());
  const city = useOldCity();
  useAutoAreas(sight, city);
  const online = useOnline();
  const opening = useOpening(areas, sight);
  const [notices, setNotices] = useAtom(keepNoticesAtom);
  /** The last tap: the ground it was for, and why it was refused. */
  const [tap, setTap] = useState<{ on: string; error?: CommandError } | null>(
    null,
  );
  const picking = useAtomValue(pickingAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const isTalking = useAtomValue(isTalkingAtom);
  const { toasts } = useSonner();

  const ground =
    sight && areas && city !== undefined ? sayAbout(sight, areas, city) : null;
  const cells = ground?.cells ?? [];
  const { data: cities, isPending } = useQuery({
    ...worldCities(cells[0] ?? "10/0/0"),
    enabled: ground !== null,
  });
  // Whatever else has to be said comes first.
  const isBusy = isTalking || toasts.length > 0;
  if (picking || insets.bottom > 0 || isBusy) return null;

  const nameOf = (list: readonly Cell[]) =>
    areas?.find(({ cell, name }) => name && list.includes(cell))?.name ||
    cityOf(cities ?? [], list);

  const unlock = async () => {
    const on = cells.join();
    setTap({ on });
    const name = nameOf(cells);
    const result = await dispatch(
      "unlock_area",
      { cells, ...(name && { place_name: name }) },
      { source: "map" },
    );
    if (result.ok) wanted(cells);
    else void play("wrong");
    setTap(result.ok ? null : { on, error: result.error });
  };

  // A tap counts at once, and only for the ground that it was for.
  const tapped = tap?.on === cells.join() ? tap : null;
  const isAsking = tapped !== null && !tapped.error;
  if (isAsking || ground?.kind === "waiting" || opening?.isOpen === false) {
    const name = nameOf(opening?.areas.map(({ cell }) => cell) ?? cells);
    return (
      <Line isBusy>
        {name ? t("unlocking_named", { name }) : t("unlocking")}
      </Line>
    );
  }
  if (opening) {
    const name = nameOf(opening.areas.map(({ cell }) => cell));
    return (
      <Line icon={<LockOpenIcon aria-hidden className="size-4.5" />}>
        {name ? t("unlocked_named", { name }) : t("unlocked")}
      </Line>
    );
  }
  if (!online) return ground && <Line isQuiet>{t("needs_connection")}</Line>;
  if (ground) {
    if (isPending) return null;
    const name = nameOf(cells);
    const reason = tapped?.error
      ? commandErrorText(tapped.error)
      : ground.kind === "failed" && t(ground.error);
    if (reason)
      return (
        <Note
          title={name ? t("failed_named", { name }) : t("failed")}
          text={reason}
          action={t("map:retry")}
          onAction={() => void unlock()}
        />
      );
    return (
      <button
        type="button"
        className={cn(
          PLACE,
          "fade flex min-h-12 items-center gap-2 py-2 pr-4 pl-3 font-semibold focus-ring",
        )}
        onClick={() => void unlock()}
      >
        <LockOpenIcon aria-hidden className="size-4.5 shrink-0" />
        {name ? t("unlock_named", { name }) : t("unlock")}
      </button>
    );
  }
  const [notice] = notices;
  if (!notice) return null;
  return (
    <KeepNote
      notice={notice}
      onDone={() => setNotices((now) => now.filter((one) => one !== notice))}
    />
  );
}

/** What is happening. Nothing to tap. */
function Line({
  icon,
  isBusy = false,
  isQuiet = false,
  children,
}: {
  icon?: ReactNode;
  isBusy?: boolean;
  isQuiet?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      role="status"
      className={cn(
        PLACE,
        "relative flex min-h-12 items-center gap-2 overflow-hidden px-4 py-2",
        isQuiet ? "fade text-ink-soft" : "font-semibold",
        icon && "pl-3",
      )}
    >
      {icon}
      {children}
      {isBusy && (
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-0.5 -translate-x-full animate-sweep bg-linear-to-r from-transparent via-ink to-transparent"
        />
      )}
    </p>
  );
}

/** Two short lines, one thing to do, and maybe a way to say no. */
function Note({
  title,
  text,
  action,
  onAction,
  onClose,
}: {
  title: string;
  text: string;
  action: string;
  onAction: () => void;
  onClose?: () => void;
}) {
  const { t } = useTranslation("area");
  return (
    <div
      role="status"
      className={cn(PLACE, "flex min-h-12 items-center gap-3 p-1 pl-3.5")}
    >
      <span className="grid min-w-0 flex-1 py-1 leading-tight wrap-anywhere">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-ink-soft">{text}</span>
      </span>
      <span className="flex shrink-0">
        <Button className="min-h-11 px-3.5" onClick={onAction}>
          {action}
        </Button>
        {onClose && (
          <Button variant="icon" aria-label={t("not_now")} onClick={onClose}>
            <XIcon aria-hidden />
          </Button>
        )}
      </span>
    </div>
  );
}

/** About this device. The answer takes the note away, whatever it is. */
function KeepNote({
  notice: { kind, areas },
  onDone,
}: {
  notice: KeepNotice;
  onDone: () => void;
}) {
  const { t } = useTranslation("area");
  const groups = areaGroups(areas);
  const nameOf = ([area]: AreaRead[]) => area?.name || t("unnamed");
  const keep = async () => {
    onDone();
    for (const group of groups) await keepOnDevice(group, nameOf(group));
  };
  const count = groups.length;
  return (
    <Note
      title={kind === "ask" ? t("keep_ask") : t("lost", { count })}
      text={
        kind === "ask"
          ? t("keep_what", {
              name: nameOf(groups[0] ?? []),
              size: sizeText(sizeOf(areas)),
            })
          : t("lost_why", { count })
      }
      action={kind === "ask" ? t("keep") : t("load_again")}
      onAction={() => void keep()}
      onClose={onDone}
    />
  );
}
