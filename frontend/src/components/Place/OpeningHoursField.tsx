import {
  closesNextDay,
  isAllDay,
  weekdayName,
  WEEKDAYS,
} from "@/components/Place/hours";
import type { PlaceFormInput } from "@/components/Place/placeFormSchema";
import { Button } from "@/components/ui/button";
import {
  FormControl,
  FormField,
  FormGroupLabel,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Trash2Icon } from "lucide-react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

const NEW_RULE = { days: [1, 2, 3, 4, 5], open: "09:00", close: "18:00" };

export function OpeningHoursField() {
  const { t } = useTranslation("place");
  const { fields, append, remove } = useFieldArray<
    PlaceFormInput,
    "opening_rules"
  >({ name: "opening_rules" });

  return (
    <section className="grid gap-3">
      <h2 className="text-sm font-semibold text-ink-soft">{t("hours")}</h2>
      {fields.length === 0 && <p>{t("hours_always")}</p>}
      {fields.map(({ id }, index) => (
        <Rule key={id} index={index} onRemove={() => remove(index)} />
      ))}
      <Button variant="quiet" onClick={() => append({ ...NEW_RULE })}>
        {t("hours_add")}
      </Button>
    </section>
  );
}

function Rule({ index, onRemove }: { index: number; onRemove: () => void }) {
  const { t, i18n } = useTranslation("place");
  const { control } = useFormContext<PlaceFormInput>();
  const rule = useWatch({ control, name: `opening_rules.${index}` });
  const name = `opening_rules.${index}` as const;

  return (
    <fieldset className="m-0 grid min-w-0 gap-3 rounded-md border border-hud-line p-3">
      <legend className="sr">{t("hours_group", { number: index + 1 })}</legend>
      <FormField
        control={control}
        name={`${name}.days`}
        render={({ field }) => (
          <FormItem>
            <FormGroupLabel>{t("hours_days")}</FormGroupLabel>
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
      <div className="flex items-start gap-3">
        <TimeField name={`${name}.open`} label={t("hours_opens")} />
        <TimeField name={`${name}.close`} label={t("hours_closes")} />
        <Button
          variant="icon"
          className="mt-7.5 text-danger"
          aria-label={t("hours_remove")}
          onClick={onRemove}
        >
          <Trash2Icon aria-hidden />
        </Button>
      </div>
      {rule?.open && rule.close && closesNextDay(rule) && (
        <p className="text-sm text-ink-soft">
          {t(isAllDay(rule) ? "hours_all_day" : "hours_next_day")}
        </p>
      )}
    </fieldset>
  );
}

function TimeField({
  name,
  label,
}: {
  name: `opening_rules.${number}.${"open" | "close"}`;
  label: string;
}) {
  const { control } = useFormContext<PlaceFormInput>();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="min-w-0 flex-1">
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
