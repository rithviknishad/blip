import type { MissionFormValues } from "@/components/MissionForm/missionFormSchema";
import { Button } from "@/components/ui/button";
import {
  FormControl,
  FormField,
  FormGroupLabel,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { Select } from "@/components/ui/select";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useFormContext } from "react-hook-form";
import { useTranslation } from "react-i18next";

/** The missions this one waits for. At most 10. */
export function AfterField({ missionId }: { missionId?: string }) {
  const { t } = useTranslation("mission");
  const { control } = useFormContext<MissionFormValues>();
  const { data: missions = [] } = useQuery(queries.missions());

  return (
    <FormField
      control={control}
      name="after"
      render={({ field: { value, onChange } }) => {
        const chosen = value
          .map((id) => missions.find((mission) => mission.id === id))
          .filter((mission) => mission !== undefined);
        const options = missions
          .filter(({ id }) => id !== missionId && !value.includes(id))
          .map(({ id, title }) => ({ value: id, label: title }));
        return (
          <FormItem>
            <FormGroupLabel>{t("field_after")}</FormGroupLabel>
            <ul className="grid gap-2">
              {chosen.map(({ id, title }) => (
                <li
                  key={id}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-md border border-hud-line bg-hud-raised px-3"
                >
                  <span className="min-w-0 wrap-anywhere">{title}</span>
                  <Button
                    variant="icon"
                    aria-label={t("clear", { field: title })}
                    onClick={() =>
                      onChange(value.filter((item) => item !== id))
                    }
                  >
                    <XIcon aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
            {value.length < 10 && (
              <FormControl group>
                <Select
                  value={null}
                  placeholder={t("field_after")}
                  options={options}
                  onValueChange={(id) => onChange([...value, id])}
                />
              </FormControl>
            )}
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}
