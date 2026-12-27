import {
  dayBefore,
  isoWeekday,
  type DayValue,
  type MissionFormValues,
} from "@/components/MissionForm/missionFormSchema";
import { OptionalInput } from "@/components/MissionForm/OptionalInput";
import { weekdayName } from "@/components/Place/hours";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { MissionRead } from "@/types/mission/mission";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

const SHORT = "short" as const;

/** Adds days to an ISO date. Works in UTC, so no zone can shift it. */
export function addDays(date: string, days: number) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Seven rows of the week that holds `today`, moved a week at a time. */
export function RosterEditor({
  mission,
  today,
}: {
  mission?: MissionRead;
  today: string;
}) {
  const { t, i18n } = useTranslation("mission");
  const { control, getValues, setValue } = useFormContext<MissionFormValues>();
  const edited = useWatch({ control, name: "days" });
  const [weeks, setWeeks] = useState(0);
  const monday = addDays(today, 1 - isoWeekday(today) + weeks * 7);

  const dates = new Intl.DateTimeFormat(i18n.language, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const utc = (date: string) => new Date(`${date}T00:00:00Z`);

  const setDay = (date: string, value: DayValue) =>
    setValue(
      "days",
      { ...getValues("days"), [date]: value },
      { shouldDirty: true },
    );

  return (
    <div className="grid gap-2">
      <div className="-mx-3 flex items-center justify-between">
        <Button
          variant="icon"
          aria-label={t("roster_earlier")}
          onClick={() => setWeeks((value) => value - 1)}
        >
          <ChevronLeftIcon aria-hidden />
        </Button>
        <p aria-live="polite" className="text-sm font-medium tabular-nums">
          {`${dates.format(utc(monday))} – ${dates.format(utc(addDays(monday, 6)))}`}
        </p>
        <Button
          variant="icon"
          aria-label={t("roster_later")}
          onClick={() => setWeeks((value) => value + 1)}
        >
          <ChevronRightIcon aria-hidden />
        </Button>
      </div>
      {Array.from({ length: 7 }, (_, index) => {
        const date = addDays(monday, index);
        const row = edited[date] ?? dayBefore(mission, date);
        const day = weekdayName(isoWeekday(date), i18n.language, SHORT);
        const label = t("roster_on", { day });
        return (
          <div
            key={date}
            className="flex flex-wrap items-center gap-2 border-t border-hud-line pt-2"
          >
            <div className="w-12 leading-tight whitespace-nowrap">
              <p className="text-sm font-medium">{day}</p>
              <p className="text-sm text-ink-soft">{dates.format(utc(date))}</p>
            </div>
            {row.on ? (
              <div className="order-last grid min-w-0 basis-full grid-cols-2 gap-2 min-[360px]:order-none min-[360px]:flex-1 min-[360px]:basis-0">
                <OptionalInput
                  type="time"
                  // No clear button: there is no room, and the picker has one.
                  className="px-1 text-center text-[16px] tracking-tight"
                  label={t("roster_from", { day })}
                  aria-label={t("roster_from", { day })}
                  value={row.window_start}
                  onValueChange={(window_start) =>
                    setDay(date, { ...row, window_start })
                  }
                />
                <OptionalInput
                  type="time"
                  // No clear button: there is no room, and the picker has one.
                  className="px-1 text-center text-[16px] tracking-tight"
                  label={t("roster_to", { day })}
                  aria-label={t("roster_to", { day })}
                  value={row.window_end}
                  onValueChange={(window_end) =>
                    setDay(date, { ...row, window_end })
                  }
                />
              </div>
            ) : (
              <button
                type="button"
                aria-label={`${day}, ${t("roster_day_off")}`}
                className="min-h-12 flex-1 rounded-md text-left text-sm text-ink-soft focus-ring hover:text-ink"
                onClick={() =>
                  setDay(date, { on: true, window_start: "", window_end: "" })
                }
              >
                {t("roster_day_off")}
              </button>
            )}
            <Switch
              className="ml-auto"
              aria-label={label}
              checked={row.on}
              onCheckedChange={(on) =>
                setDay(
                  date,
                  on
                    ? { ...row, on }
                    : { on: false, window_start: "", window_end: "" },
                )
              }
            />
          </div>
        );
      })}
      <p className="text-sm text-ink-soft">{t("roster_hint")}</p>
    </div>
  );
}
