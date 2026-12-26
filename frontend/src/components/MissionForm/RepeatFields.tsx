import type { MissionFormValues } from "@/components/MissionForm/missionFormSchema";
import { RosterEditor } from "@/components/MissionForm/RosterEditor";
import { WEEKDAYS, closesNextDay, weekdayName } from "@/components/Place/hours";
import {
  FormControl,
  FormField,
  FormGroupLabel,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { MissionRead } from "@/types/mission/mission";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

/** The fields that depend on how the mission repeats. */
export function RepeatFields({
  mission,
  today,
}: {
  mission?: MissionRead;
  today: string;
}) {
  const { t, i18n } = useTranslation("mission");
  const { control } = useFormContext<MissionFormValues>();
  const repeat = useWatch({ control, name: "repeat" });
  const window = useWatch({ control, name: ["window_start", "window_end"] });
  const [start, end] = window;
  const once = repeat === "once";
  const roster = repeat === "roster";

  return (
    <>
      {repeat === "daily" || repeat === "weekly" || repeat === "monthly" ? (
        <EveryField repeat={repeat} />
      ) : null}
      {repeat === "weekly" && (
        <FormField
          control={control}
          name="weekdays"
          render={({ field }) => (
            <FormItem>
              <FormGroupLabel>{t("field_weekdays")}</FormGroupLabel>
              <FormControl group>
                <ToggleGroup
                  multiple
                  value={field.value.map(String)}
                  onValueChange={(days) =>
                    field.onChange(days.map(Number).sort((a, b) => a - b))
                  }
                >
                  {WEEKDAYS.map((day) => (
                    <ToggleGroupItem
                      key={day}
                      value={String(day)}
                      aria-label={weekdayName(day, i18n.language, "long")}
                    >
                      {weekdayName(day, i18n.language, "narrow")}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
      {repeat === "monthly" && (
        <FormField
          control={control}
          name="day_of_month"
          render={({ field: { value, onChange, ...field } }) => (
            <FormItem>
              <FormLabel>{t("field_day_of_month")}</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={31}
                  value={value}
                  onChange={(event) => onChange(Number(event.target.value))}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
      <div className="grid grid-cols-2 gap-3">
        <FormField
          control={control}
          name="starts_on"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("field_when")}</FormLabel>
              <FormControl>
                <Input {...field} type="date" className="appearance-none" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {once ? (
          <FormField
            control={control}
            name="due_on"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("field_due")}</FormLabel>
                <FormControl>
                  <Input {...field} type="date" className="appearance-none" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ) : (
          <FormField
            control={control}
            name="ends_on"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("field_ends")}</FormLabel>
                <FormControl>
                  <Input {...field} type="date" className="appearance-none" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}
      </div>
      {roster ? (
        <section className="grid gap-2">
          <p className="text-sm font-semibold text-ink-soft">
            {t("field_window")}
          </p>
          <RosterEditor mission={mission} today={today} />
        </section>
      ) : (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <TimeField name="window_start" label={t("field_from")} />
            <TimeField name="window_end" label={t("field_to")} />
          </div>
          {start && end && closesNextDay({ open: start, close: end }) && (
            <p className="text-sm text-ink-soft">{t("next_day_hint")}</p>
          )}
        </div>
      )}
    </>
  );
}

function EveryField({ repeat }: { repeat: "daily" | "weekly" | "monthly" }) {
  const { t } = useTranslation("mission");
  const { control } = useFormContext<MissionFormValues>();
  const label = (count: number) =>
    count === 1 ? t(`every_${repeat}_one`) : t(`every_${repeat}`, { count });
  return (
    <FormField
      control={control}
      name="every"
      render={({ field: { value, onChange } }) => {
        // A mission saved with a longer gap still shows its own value.
        const counts = [
          ...new Set([...Array.from({ length: 12 }, (_, i) => i + 1), value]),
        ].sort((a, b) => a - b);
        return (
          <FormItem>
            <FormLabel>{t("field_every")}</FormLabel>
            <FormControl>
              <Select
                value={String(value)}
                onValueChange={(next) => onChange(Number(next))}
                options={counts.map((count) => ({
                  value: String(count),
                  label: label(count),
                }))}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}

function TimeField({
  name,
  label,
}: {
  name: "window_start" | "window_end";
  label: string;
}) {
  const { control } = useFormContext<MissionFormValues>();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="min-w-0">
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input {...field} type="time" className="appearance-none" />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
