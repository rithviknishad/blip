import { dispatchBatch, type CommandError } from "@/commands";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { AfterField } from "@/components/MissionForm/AfterField";
import {
  failuresOf,
  formChanged,
  missionCommands,
  missionFormSchema,
  missionFormValues,
  mustAskBeforeLeaving,
  REPEATS,
  undoThenShow,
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
import { useWorld } from "@/world/useWorld";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

const KIND_WORDS = {
  main: "main",
  chore: "chores",
  exploration: "explore",
} as const;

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
  // The mission as it was when the form opened. A change made elsewhere since
  // then is not sent back, and everything is compared with this.
  const [opened] = useState(mission);
  const [initial] = useState(() => missionFormValues(opened, today));
  const form = useForm<MissionFormValues>({
    resolver: zodResolver(missionFormSchema),
    defaultValues: initial,
  });
  const { isSubmitting, errors } = form.formState;
  const values = useWatch({ control: form.control }) as MissionFormValues;

  const changed = formChanged(values, initial, opened);
  // Set once saved, so the form may leave without asking.
  const [savedId, setSavedId] = useState<string | null>(null);
  const mustAsk = () =>
    mustAskBeforeLeaving({ changed, saved: savedId !== null });
  const blocker = useBlocker({
    shouldBlockFn: mustAsk,
    enableBeforeUnload: mustAsk,
    withResolver: true,
  });
  const leaveAfterSave = useEffectEvent(onSaved);
  useEffect(() => {
    if (savedId !== null) leaveAfterSave(savedId);
  }, [savedId]);

  const translate = (key: string, options?: Record<string, string>) =>
    String(t(key as never, options as never));

  /** Puts each failure under its field, or above the button. */
  function showFailures(error: CommandError, chosen: string[]) {
    const known = chosen
      .map((id) => missions.find((item) => item.id === id))
      .filter((item) => item !== undefined)
      .map(({ id, title }) => ({ id, title }));
    for (const { field, message } of failuresOf(error, known, translate)) {
      if (field === "root") form.setError("root", { message });
      else form.setError(field, { message }, { shouldFocus: true });
    }
  }

  const save = form.handleSubmit(async (value) => {
    form.clearErrors();
    const commands = missionCommands(value, opened);
    if (commands.length === 0) return onLeave();
    const result = await dispatchBatch(commands, { source: "form" });
    if (result.ok) {
      const id =
        opened?.id ??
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
    // A batch that wrote part of itself is taken back first, so a retry does
    // not make a second mission. The form keeps what the user typed.
    await undoThenShow(result.undo, () => {
      if (failed && !failed.ok) showFailures(failed.error, value.after);
      else form.setError("root", { message: t("error_save") });
    });
  });

  const kinds = MISSION_KINDS.map((kind) => ({
    value: kind,
    label: t(`hud:${KIND_WORDS[kind]}`),
    icon: <MissionIcon kind={kind} className="size-10" />,
  }));
  const placeOptions = [
    { value: "", label: t("anywhere") },
    ...places.map(({ id, name }) => ({ value: id, label: name })),
  ];

  return (
    <Form {...form}>
      <SheetHeader
        title={opened ? t("edit_title") : t("new_title")}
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
                    onValueChange={(next) => {
                      onChange(next);
                      // Dates the roster showed are not kept for another repeat.
                      if (next !== "roster") form.setValue("days", {});
                    }}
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
          <RepeatFields mission={opened} today={today} />
          <AfterField missionId={opened?.id} />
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
