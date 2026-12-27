import { dispatch, type CommandError } from "@/commands";
import { areaGroups } from "@/commands/areas";
import { keepOnDevice } from "@/components/Area/keepOnDevice";
import { sizeText } from "@/components/Area/size";
import { hereAtom, loadingAtom, sizeOf } from "@/components/Area/useKeptAreas";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { LoadFailed } from "@/components/Common/LoadFailed";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { HudSheet, SheetBody, SheetHeader } from "@/components/ui/hud-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { commandErrorText } from "@/lib/commandErrors";
import { cn } from "@/lib/utils";
import type { AreaRead } from "@/types/area/area";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import {
  DownloadIcon,
  HouseIcon,
  LockOpenIcon,
  MapIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/** What a device keeps of these areas, in bytes. */
const sizeHere = (areas: readonly AreaRead[], here: ReadonlySet<string>) =>
  sizeOf(areas.filter(({ file }) => file && here.has(file)));

/** Every unlocked part of the map: its size, whether it is here, and the home. */
export function AreasSheet() {
  const { t } = useTranslation("area");
  const navigate = useNavigate();
  const { data, error, refetch, isFetching } = useQuery(queries.areas());
  const here = useAtomValue(hereAtom);
  const total = sizeText(sizeOf(data ?? []));

  return (
    <main>
      <HudSheet
        label={t("title")}
        tall
        onClose={() => void navigate({ to: "/" })}
      >
        <SheetHeader
          title={t("title")}
          onBack={() => void navigate({ to: "/settings" })}
        />
        <SheetBody>
          <ConnectionNote cannot={t("no_changes")} />
          {!data && error && (
            <LoadFailed
              text={t("load_failed")}
              retrying={isFetching}
              onRetry={() => void refetch()}
            />
          )}
          {!data && !error && (
            <div aria-busy className="grid gap-2 border-t border-hud-line py-4">
              <Skeleton className="h-4.5 w-2/5" />
              <Skeleton className="h-3.5 w-3/5" />
            </div>
          )}
          {data?.length === 0 && (
            <EmptyState
              icon={<MapIcon aria-hidden className="size-7 text-ink-faint" />}
              title={t("empty_title")}
              text={t("empty_body")}
            />
          )}
          {data && data.length > 0 && (
            <>
              <ul className="grid pt-1.5">
                {areaGroups(data).map((group) => (
                  <AreaRow key={group[0]!.cell} group={group} />
                ))}
              </ul>
              <div className="grid gap-1 border-t border-hud-line pt-3 text-sm text-ink-soft">
                <p className="text-ink">
                  {here
                    ? t("total", {
                        size: total,
                        here: sizeText(sizeHere(data, here)),
                      })
                    : t("total_only", { size: total })}
                </p>
                <p>{t("home_hint")}</p>
              </div>
            </>
          )}
        </SheetBody>
      </HudSheet>
    </main>
  );
}

function AreaRow({ group }: { group: AreaRead[] }) {
  const { t } = useTranslation("area");
  const online = useOnline();
  const here = useAtomValue(hereAtom);
  const loading = useAtomValue(loadingAtom);
  const [working, setWorking] = useState(false);

  const [first] = group as [AreaRead];
  const name = first.name || t("unnamed");
  const isHome = group.some(({ is_home }) => is_home);
  const failed = group.find(({ state }) => state === "failed");
  const isReady = group.every(({ state }) => state === "ready");
  const missing = group.filter(({ file }) => file && !here?.has(file));
  const isLoading = group.some(({ file }) => file && loading.has(file));

  const status = () => {
    if (failed) return t(failed.error ?? "source_unavailable");
    if (!isReady) return t("unlocking");
    const size = sizeText(sizeOf(group));
    if (isLoading) return t("loading", { size });
    if (!here) return size;
    return t(missing.length ? "not_here" : "here", { size });
  };

  /** Runs one command, and says why when it was refused. */
  const run = async (
    command: Promise<{ ok: true } | { ok: false; error: CommandError }>,
    done?: string,
  ) => {
    setWorking(true);
    const result = await command;
    setWorking(false);
    if (result.ok) {
      if (done) toast(done);
    } else if (result.error.code !== "declined")
      toast.error(commandErrorText(result.error));
  };
  const chosen = { area_id: first.id, area_name: name };

  return (
    <li
      data-row
      className="flex min-h-16 items-center gap-1 border-t border-hud-line py-1.5"
    >
      <Button
        variant="icon"
        aria-label={t(isHome ? "is_home" : "make_home", { name })}
        aria-pressed={isHome}
        disabled={!online || working}
        className={cn(
          "-ml-2.5",
          isHome ? "text-ink [&_svg]:fill-current" : "text-ink-faint",
        )}
        onClick={() => !isHome && void run(dispatch("set_home_area", chosen))}
      >
        <HouseIcon aria-hidden />
      </Button>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium wrap-anywhere">{name}</span>
        <span className={cn("text-sm", failed ? "text-warn" : "text-ink-soft")}>
          {status()}
        </span>
      </span>
      <span className="-mr-2.5 flex shrink-0 gap-1">
        {failed && (
          <Button
            variant="icon"
            aria-label={t("retry_label", { name })}
            disabled={!online || working}
            onClick={() =>
              void run(
                dispatch("unlock_area", {
                  cells: group.map(({ cell }) => cell).slice(0, 4),
                  place_name: first.name || undefined,
                }),
              )
            }
          >
            <LockOpenIcon aria-hidden />
          </Button>
        )}
        {here && isReady && missing.length > 0 && !isLoading && (
          <Button
            variant="icon"
            aria-label={t("keep_label", { name })}
            disabled={!online}
            onClick={() => void keepOnDevice(missing, name)}
          >
            <DownloadIcon aria-hidden />
          </Button>
        )}
        {!isHome && (
          <Button
            variant="icon"
            aria-label={t("remove_label", { name })}
            disabled={!online || working}
            onClick={() =>
              void run(dispatch("remove_area", chosen), t("removed", { name }))
            }
          >
            <Trash2Icon aria-hidden />
          </Button>
        )}
      </span>
    </li>
  );
}
