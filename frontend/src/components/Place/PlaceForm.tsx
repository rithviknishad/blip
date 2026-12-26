import { dispatch } from "@/commands";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { DiscardQuestion } from "@/components/Common/DiscardQuestion";
import { CategoryIcon } from "@/components/Place/categories";
import { OpeningHoursField } from "@/components/Place/OpeningHoursField";
import {
  placeFormSchema,
  placeFormValues,
  savePlaceArgs,
  type PlaceFormInput,
  type PlaceFormOutput,
} from "@/components/Place/placeFormSchema";
import { PositionField } from "@/components/Place/PositionField";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormGroupLabel,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { SheetBody, SheetFooter, SheetHeader } from "@/components/ui/hud-sheet";
import { Input, Textarea } from "@/components/ui/input";
import { RadioTiles } from "@/components/ui/radio-tiles";
import { Segments } from "@/components/ui/segments";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import { PLACE_CATEGORIES, type PlaceRead } from "@/types/place/place";
import { useOnline } from "@/Utils/request/connectivity";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { useForm, type FieldPath } from "react-hook-form";
import { useTranslation } from "react-i18next";

const RADIUS_CHOICES = [50, 100, 200];

/** The form field that shows a problem the server or a schema has found. */
function fieldFor(path: string): FieldPath<PlaceFormInput> | "root" {
  const [name] = path.split(".");
  if (name === "latitude" || name === "longitude" || name === "source")
    return "position";
  return Object.hasOwn(placeFormSchema.shape, name)
    ? (path as FieldPath<PlaceFormInput>)
    : "root";
}

export function PlaceForm({
  place,
  onSaved,
  onBack,
}: {
  /** The place to edit. Without one, the form makes a new place. */
  place?: PlaceRead;
  onSaved: (placeId: string) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation(["place", "mission"]);
  const formId = useId();
  const online = useOnline();
  const form = useForm<PlaceFormInput, unknown, PlaceFormOutput>({
    resolver: zodResolver(placeFormSchema),
    defaultValues: placeFormValues(place),
  });
  const { isSubmitting, isDirty, errors } = form.formState;
  // Set once saved, so the form may leave without asking.
  const [savedId, setSavedId] = useState<string | null>(null);
  const leaveAfterSave = useEffectEvent(onSaved);
  useEffect(() => {
    if (savedId !== null) leaveAfterSave(savedId);
  }, [savedId]);

  const save = form.handleSubmit(async (values) => {
    const args = savePlaceArgs(values, place);
    if (!args) return onBack();
    const result = await dispatch("save_place", args);
    if (result.ok) {
      toastWithUndo(t("saved", { name: result.data.name }), result.undo);
      setSavedId(result.data.id);
      return;
    }
    const { error } = result;
    for (const { path, message } of error.fields)
      form.setError(fieldFor(path), { message }, { shouldFocus: true });
    if (error.fields.length === 0)
      form.setError("root", { message: commandErrorText(error) });
  });

  const radii = [
    ...new Set([...RADIUS_CHOICES, place?.arrival_radius_m ?? 100]),
  ].sort((a, b) => a - b);

  return (
    <Form {...form}>
      <SheetHeader title={place?.name ?? t("new_title")} onBack={onBack} />
      <SheetBody>
        <ConnectionNote />
        <form
          id={formId}
          onSubmit={save}
          noValidate
          className="grid grid-cols-1 gap-5 pt-1.5"
        >
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("name")}</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="off" enterKeyHint="done" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <PositionField saved={!!place} />
          <FormField
            control={form.control}
            name="aliases"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("aliases")}</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="off" enterKeyHint="done" />
                </FormControl>
                <FormDescription>{t("aliases_hint")}</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="category"
            render={({ field: { value, onChange } }) => (
              <FormItem>
                <FormGroupLabel>{t("category")}</FormGroupLabel>
                <FormControl group>
                  <RadioTiles
                    value={value}
                    onValueChange={onChange}
                    tiles={PLACE_CATEGORIES.map((category) => ({
                      value: category,
                      label: t(`categories.${category}`),
                      icon: <CategoryIcon category={category} />,
                    }))}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          <OpeningHoursField />
          <FormField
            control={form.control}
            name="arrival_radius_m"
            render={({ field: { value, onChange } }) => (
              <FormItem>
                <FormGroupLabel>{t("radius")}</FormGroupLabel>
                <FormControl group>
                  <Segments
                    value={value}
                    onValueChange={onChange}
                    options={radii.map((metres) => ({
                      value: metres,
                      label: t("metres", { count: metres }),
                    }))}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="notes"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("mission:field_notes")}</FormLabel>
                <FormControl>
                  <Textarea {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </form>
      </SheetBody>
      <SheetFooter className="flex-wrap">
        {errors.root?.message && (
          <p role="alert" className="w-full text-sm text-danger">
            {errors.root.message}
          </p>
        )}
        <Button
          type="submit"
          form={formId}
          variant="primary"
          disabled={isSubmitting || !online}
        >
          {t(isSubmitting ? "mission:saving" : "save")}
        </Button>
      </SheetFooter>
      <DiscardQuestion unsaved={() => isDirty && savedId === null} />
    </Form>
  );
}
