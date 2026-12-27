import type { MissionFormValues } from "@/components/MissionForm/missionFormSchema";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useWorld } from "@/world/useWorld";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

/** The chapter of a mission, and whether that is complete without it. */
export function ChapterFields() {
  const { t } = useTranslation("chapter");
  const { control } = useFormContext<MissionFormValues>();
  const chosen = useWatch({ control, name: "chapter" });
  const chapters = useWorld().chapters.filter(
    ({ id, derived }) => id === chosen || derived.status !== "finished",
  );
  // Nobody who has no chapters needs to know about them here.
  if (chapters.length === 0) return null;

  return (
    <>
      <FormField
        control={control}
        name="chapter"
        render={({ field: { value, onChange } }) => (
          <FormItem>
            <FormLabel>{t("field_chapter")}</FormLabel>
            <FormControl>
              <Select
                value={value}
                onValueChange={onChange}
                options={[
                  { value: "", label: t("no_chapter") },
                  ...chapters.map(({ id, title }) => ({
                    value: id,
                    label: title,
                  })),
                ]}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      {chosen !== "" && (
        <FormField
          control={control}
          name="optional"
          render={({ field: { value, onChange } }) => (
            <FormItem className="gap-0">
              <div className="flex items-center justify-between gap-4">
                <FormLabel className="text-md text-ink">
                  {t("optional")}
                </FormLabel>
                <FormControl>
                  <Switch checked={value} onCheckedChange={onChange} />
                </FormControl>
              </div>
              <FormDescription>{t("optional_hint")}</FormDescription>
            </FormItem>
          )}
        />
      )}
    </>
  );
}
