import { ItemInput } from "@/components/Checklist/ItemInput";
import { Button } from "@/components/ui/button";
import {
  FormControl,
  FormField,
  FormGroupLabel,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { XIcon } from "lucide-react";
import { useFormContext } from "react-hook-form";
import { useTranslation } from "react-i18next";

/** The list of a mission or a chapter in its form: `checklist`, one text each. */
export function ChecklistField() {
  const { t } = useTranslation("chapter");
  const { control, clearErrors } = useFormContext<{ checklist: string[] }>();

  return (
    <FormField
      control={control}
      name="checklist"
      render={({ field: { value, onChange } }) => (
        <FormItem>
          <FormGroupLabel>{t("checklist")}</FormGroupLabel>
          {value.length > 0 && (
            <ul className="grid gap-2">
              {value.map((text, index) => (
                <li
                  key={`${index} ${text}`}
                  className="flex min-h-12 items-center justify-between gap-2 rounded-md border border-hud-line bg-hud-raised pl-3"
                >
                  <span className="min-w-0 py-1.5 wrap-anywhere">{text}</span>
                  <Button
                    variant="icon"
                    aria-label={t("checklist_remove", { item: text })}
                    onClick={() => {
                      onChange(value.filter((_, at) => at !== index));
                      clearErrors("checklist");
                    }}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <FormControl group>
            <ItemInput
              keepOnBlur
              onAdd={(text) => {
                onChange([...value, text]);
                return true;
              }}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
