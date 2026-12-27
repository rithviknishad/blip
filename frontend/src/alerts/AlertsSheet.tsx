import { plainNext } from "@/ai/plainNext";
import alertApi from "@/alerts/alertApi";
import {
  alertDevice,
  alertSettings,
  switchOff,
  switchOn,
} from "@/alerts/device";
import type { AlertRules, AlertSettings } from "@/alerts/types";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { LoadFailed } from "@/components/Common/LoadFailed";
import { Button } from "@/components/ui/button";
import { HudSheet, SheetBody, SheetHeader } from "@/components/ui/hud-sheet";
import { Segments } from "@/components/ui/segments";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { timeText } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useOnline } from "@/Utils/request/connectivity";
import { callApi } from "@/Utils/request/query";
import { useWorld } from "@/world/useWorld";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/** One row: a line above it, as in the settings. */
const block = "grid gap-2 border-t border-hud-line py-3";
const name = "font-medium";
const MINUTES = [5, 15, 30] as const;

/** Whether this device tells me about a mission, and when it stays quiet. */
export function AlertsSheet() {
  const { t } = useTranslation("alerts");
  const navigate = useNavigate();
  const settings = useQuery(alertSettings);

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
          <ConnectionNote cannot={t("need_connection")} />
          {settings.data ? (
            <Rows settings={settings.data} />
          ) : settings.error ? (
            <LoadFailed
              text={t("load_failed")}
              retrying={settings.isFetching}
              onRetry={() => void settings.refetch()}
            />
          ) : (
            <Loading />
          )}
        </SheetBody>
      </HudSheet>
    </main>
  );
}

function Rows({ settings }: { settings: AlertSettings }) {
  const { t } = useTranslation("alerts");
  const queryClient = useQueryClient();
  const online = useOnline();
  const world = useWorld();
  const { data: device } = useQuery(alertDevice);
  /** Where the switch goes, while it is on its way. */
  const [turning, setTurning] = useState<boolean | null>(null);
  const [testing, setTesting] = useState(false);
  const ids = { before: useId(), quiet: useId(), from: useId(), to: useId() };

  const isOn = device?.state === "on";

  const turn = async (on: boolean) => {
    setTurning(on);
    try {
      if (on) await switchOn(queryClient);
      else if (device) await switchOff(queryClient, device);
    } catch {
      toast.error(t("failed"));
    }
    setTurning(null);
  };

  const save = async (change: Partial<AlertRules>) => {
    const { queryKey } = alertSettings;
    const before = queryClient.getQueryData(queryKey);
    queryClient.setQueryData(queryKey, (old) => old && { ...old, ...change });
    try {
      const saved = await callApi(alertApi.updateSettings, { body: change });
      queryClient.setQueryData(queryKey, saved);
    } catch {
      queryClient.setQueryData(queryKey, before);
      toast.error(t("failed"));
    }
  };

  const test = async (id: string) => {
    setTesting(true);
    try {
      await callApi(alertApi.test, {
        pathParams: { id },
        body: { mission_id: plainNext(world)?.id ?? null },
      });
      toast(t("test_sent"));
    } catch {
      toast.error(t("failed"));
    }
    setTesting(false);
  };

  /** Why there are no alerts here, and how to change it. */
  const problem = () => {
    switch (device?.state) {
      case "home_screen":
        return t("home_screen");
      case "unsupported":
        return t("unsupported");
      case "denied":
        return window.matchMedia("(display-mode: standalone)").matches
          ? t("denied_app")
          : t("denied_browser");
      default:
        return null;
    }
  };
  const why = problem();

  return (
    <div className="grid pt-1.5">
      <div data-row className={block}>
        <div className="flex min-h-(--tap) items-center justify-between gap-4">
          <span className={name}>{t("device")}</span>
          {!why && (
            <Switch
              aria-label={t("device")}
              className="data-disabled:opacity-50"
              checked={turning ?? isOn}
              disabled={!online || !device || turning !== null}
              onCheckedChange={(on) => void turn(on)}
            />
          )}
        </div>
        <p
          role={why ? "status" : undefined}
          className={cn(
            "text-sm text-ink-soft",
            device?.state === "denied" && "text-warn",
          )}
        >
          {why ?? t("what")}
        </p>
      </div>

      {isOn && (
        <fieldset
          disabled={!online}
          className="group/rules m-0 grid min-w-0 border-0 p-0"
        >
          <section data-row aria-labelledby={ids.before} className={block}>
            <p id={ids.before} className={name}>
              {t("before")}
            </p>
            <Segments
              aria-labelledby={ids.before}
              disabled={!online}
              className="group-disabled/rules:opacity-50"
              value={settings.minutes_before}
              onValueChange={(minutes_before) => void save({ minutes_before })}
              options={MINUTES.map((minutes) => ({
                value: minutes,
                label: t("minutes", { minutes }),
              }))}
            />
          </section>

          <section data-row aria-labelledby={ids.quiet} className={block}>
            <p id={ids.quiet} className={name}>
              {t("quiet")}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid min-w-0 gap-1.5">
                <p id={ids.from} className="text-sm text-ink-soft">
                  {t("quiet_from")}
                </p>
                <TimeSelect
                  labelledBy={`${ids.quiet} ${ids.from}`}
                  value={settings.quiet_from}
                  onChange={(quiet_from) => void save({ quiet_from })}
                />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <p id={ids.to} className="text-sm text-ink-soft">
                  {t("quiet_to")}
                </p>
                <TimeSelect
                  labelledBy={`${ids.quiet} ${ids.to}`}
                  value={settings.quiet_to}
                  onChange={(quiet_to) => void save({ quiet_to })}
                />
              </div>
            </div>
            <p className="text-sm text-ink-soft">{t("quiet_hint")}</p>
          </section>

          <div data-row className={block}>
            <Button
              disabled={!online || testing || !device?.id}
              onClick={() => device?.id && void test(device.id)}
            >
              {t("test")}
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  );
}

const HALF_HOURS = Array.from({ length: 48 }, (_, index) => {
  const hour = String(Math.floor(index / 2)).padStart(2, "0");
  return `${hour}:${index % 2 ? "30" : "00"}`;
});

/** A time of day, by the half hour. Another one that was saved is there too. */
function TimeSelect({
  value,
  onChange,
  labelledBy,
}: {
  value: string;
  onChange: (value: string) => void;
  labelledBy: string;
}) {
  const times = HALF_HOURS.includes(value)
    ? HALF_HOURS
    : [...HALF_HOURS, value].sort();
  return (
    <Select
      aria-labelledby={labelledBy}
      className="group-disabled/rules:opacity-50"
      value={value}
      onValueChange={onChange}
      options={times.map((time) => ({
        value: time,
        label: timeText(time, "en"),
      }))}
    />
  );
}

function Loading() {
  return (
    <div aria-busy className="grid gap-2 border-t border-hud-line py-4">
      <Skeleton className="h-4.5 w-3/5" />
      <Skeleton className="h-3.5 w-4/5" />
    </div>
  );
}
