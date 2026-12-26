import { dispatchBatch } from "@/commands";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { AfterField } from "@/components/MissionForm/AfterField";
import {
  fieldFor,
  missionCommands,
  missionFormSchema,
  missionFormValues,
  REPEATS,
  type MissionFormValues,
} from "@/components/MissionForm/missionFormSchema";
import { RepeatFields } from "@/components/MissionForm/RepeatFields";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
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
import { Select } from "@/components/ui/select";
import { dateInTimezone } from "@/lib/dates";
import { toastWithUndo } from "@/lib/undoToast";
import { MISSION_KINDS, type MissionRead } from "@/types/mission/mission";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { HTTPError } from "@/Utils/request/types";
import { useWorld } from "@/world/useWorld";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import { useTranslation } from "react-i18next";

const KIND_WORDS = {
  main: "main",
  chore: "chores",
  exploration: "explore",
} as const;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * The form for a new mission, or for a saved one. It saves with commands only.
 * Leaving with changes asks first.
 */
export function MissionForm({
  mission,
  onSaved,
  onLeave,
}: {
  /** The mission to edit. Without one, the form makes a new mission. */
  mission?: MissionRead;
  /** Called with the mission's ID once it is saved. */
  onSaved: (missionId: string) => void;
  /** Called to close the form, once the user may leave. */
  onLeave: () => void;
}) {
  const { t } = useTranslation(["mission", "place", "hud"]);
  const formId = useId();
  const online = useOnline();
  const world = useWorld();
  const today = dateInTimezone(new Date(world.now), world.timezone);
  const { data: missions = [] } = useQuery(queries.missions());
  const { data: places = [] } = useQuery(queries.places());
  const [initial] = useState(() => missionFormValues(mission, today));
  const form = useForm<MissionFormValues>({
    resolver: zodResolver(missionFormSchema),
    defaultValues: initial,
  });
  const { isSubmitting, errors } = form.formState;
  const values = useWatch({ control: form.control }) as MissionFormValues;

  // Saved: only what would be sent counts. New: anything different from the start.
  const dirty = mission
    ? missionCommands(values, mission).length > 0
    : !same(values, initial);
  // Set once saved, so the form may leave without asking.
  const [savedId, setSavedId] = useState<string | null>(null);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && savedId === null,
    withResolver: true,
  });
  const leaveAfterSave = useEffectEvent(onSaved);
  useEffect(() => {
    if (savedId !== null) leaveAfterSave(savedId);
  }, [savedId]);

  /** Puts a failure from the server under its field, or above the button. */
  function showFailure(
    error: {
      detail?: string;
      fields: readonly { path: string; message: string }[];
      cause?: unknown;
    },
    chosen: string[],
  ) {
    const cycle =
      error.cause instanceof HTTPError &&
      error.cause.errors.some(({ type }) => type === "cycle");
    if (cycle) {
      const only =
        chosen.length === 1
          ? missions.find(({ id }) => id === chosen[0])
          : undefined;
      form.setError("after", {
        message: only
          ? t("error_cycle", { title: only.title })
          : (error.detail ?? t("error_save")),
      });
      return;
    }
    if (error.fields.length === 0) {
      form.setError("root", { message: error.detail ?? t("error_save") });
      return;
    }
    for (const { path, message } of error.fields)
      form.setError(
        fieldFor(path.split(".")) as FieldPath<MissionFormValues>,
        { message },
        { shouldFocus: true },
      );
  }

  const save = form.handleSubmit(async (value) => {
    form.clearErrors();
    const commands = missionCommands(value, mission);
    if (commands.length === 0) return onLeave();
    const result = await dispatchBatch(commands, { source: "form" });
    if (result.ok) {
      const id =
        mission?.id ??
        (result.results[0]?.ok
          ? (result.results[0].data as MissionRead).id
          : "");
      toastWithUndo(t("saved", { title: value.title.trim() }), result.undo);
      setSavedId(id);
      return;
    }
    const failed = result.results.find(
      (item) => !item.ok && item.error.code !== "not_run",
    );
    if (failed && !failed.ok) showFailure(failed.error, value.after);
    else form.setError("root", { message: t("error_save") });
  });

  const kinds = MISSION_KINDS.map((kind) => ({
    value: kind,
    label: t(`hud:${KIND_WORDS[kind]}`),
    icon: <MissionIcon kind={kind} />,
  }));
  const placeOptions = [
    { value: "", label: t("anywhere") },
    ...places.map(({ id, name }) => ({ value: id, label: name })),
  ];

  return (
    <Form {...form}>
      <SheetHeader
        title={mission ? t("edit_title") : t("new_title")}
        onBack={onLeave}
      />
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
            name="title"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("field_title")}</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="off" enterKeyHint="done" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="kind"
            render={({ field: { value, onChange } }) => (
              <FormItem>
                <FormGroupLabel>{t("field_kind")}</FormGroupLabel>
                <FormControl group>
                  <RadioTiles
                    value={value}
                    onValueChange={onChange}
                    tiles={kinds}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="place"
            render={({ field: { value, onChange } }) => (
              <FormItem>
                <FormLabel>{t("field_place")}</FormLabel>
                <FormControl>
                  <Select
                    value={value}
                    onValueChange={onChange}
                    options={placeOptions}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="repeat"
            render={({ field: { value, onChange } }) => (
              <FormItem>
                <FormGroupLabel>{t("field_repeat")}</FormGroupLabel>
                <FormControl group>
                  <Segments
                    value={value}
                    onValueChange={onChange}
                    options={REPEATS.map((repeat) => ({
                      value: repeat,
                      label: t(`repeat_${repeat}`),
                    }))}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <RepeatFields mission={mission} today={today} />
          <AfterField missionId={mission?.id} />
          <FormField
            control={form.control}
            name="estimate_minutes"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("field_estimate")}</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1440}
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
                <FormLabel>{t("field_notes")}</FormLabel>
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
          {t(isSubmitting ? "saving" : "save")}
        </Button>
      </SheetFooter>
      {blocker.status === "blocked" && (
        <AlertDialog open onOpenChange={(open) => !open && blocker.reset()}>
          <AlertDialogContent>
            <AlertDialogTitle>{t("discard")}</AlertDialogTitle>
            <AlertDialogFooter>
              <Button variant="danger" onClick={blocker.proceed}>
                {t("discard_yes")}
              </Button>
              <AlertDialogCancel>{t("discard_no")}</AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Form>
  );
}
