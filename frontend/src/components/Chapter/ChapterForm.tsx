import { dispatchBatch } from "@/commands";
import {
  chapterCommands,
  chapterFormSchema,
  chapterFormValues,
  daysLater,
  fieldFor,
  movedEnd,
  type ChapterFormValues,
} from "@/components/Chapter/chapterFormSchema";
import { ChecklistField } from "@/components/Checklist/ChecklistField";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import { DiscardQuestion } from "@/components/Common/DiscardQuestion";
import { OptionalInput } from "@/components/MissionForm/OptionalInput";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { SheetBody, SheetFooter, SheetHeader } from "@/components/ui/hud-sheet";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import type { ChapterRead } from "@/types/chapter/chapter";
import { useWorld } from "@/world/useWorld";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

/** The form for a new chapter, or for a saved one. It saves with commands only. */
export function ChapterForm({
  chapter,
  hasMissions = false,
  onSaved,
  onLeave,
}: {
  /** The chapter to edit. Without one, the form makes a new one. */
  chapter?: ChapterRead;
  /** Whether something would move along with its first day. */
  hasMissions?: boolean;
  onSaved: (chapterId: string) => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation("chapter");
  const formId = useId();
  const today = useWorld().local_now.slice(0, 10);
  // As it was when the form opened. A change made elsewhere since is not sent back.
  const [opened] = useState(chapter);
  const [initial] = useState(() => chapterFormValues(opened, today));
  const [schema] = useState(() => chapterFormSchema(opened));
  const form = useForm<ChapterFormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });
  const { isSubmitting, errors, dirtyFields } = form.formState;
  const values = useWatch({ control: form.control }) as ChapterFormValues;
  const isLater = opened && daysLater(opened, values.starts_on) !== 0;

  const changed = opened
    ? chapterCommands(values, opened).length > 0
    : JSON.stringify(values) !== JSON.stringify(initial);
  const [savedId, setSavedId] = useState<string | null>(null);
  const leaveAfterSave = useEffectEvent(onSaved);
  useEffect(() => {
    if (savedId !== null) leaveAfterSave(savedId);
  }, [savedId]);

  const save = form.handleSubmit(async (value) => {
    form.clearErrors();
    const commands = chapterCommands(value, opened, chapter);
    if (commands.length === 0) return onLeave();
    const result = await dispatchBatch(commands, { source: "form" });
    if (result.ok) {
      const [first] = result.results;
      const made = first?.ok && first.name === "create_chapter";
      toastWithUndo(t("saved", { title: value.title.trim() }), result.undo);
      setSavedId(made ? (first.data as ChapterRead).id : opened!.id);
      return;
    }
    // Nothing of it stays, so that a second try doesn't move the chapter again.
    await result.undo?.();
    const failed = result.results.find(
      (item) => !item.ok && item.error.code !== "not_run",
    );
    if (!failed || failed.ok) return;
    const { error } = failed;
    for (const { path, message } of error.fields)
      form.setError(fieldFor(path), { message }, { shouldFocus: true });
    if (error.fields.length === 0)
      form.setError("root", { message: commandErrorText(error) });
  });

  return (
    <Form {...form}>
      <SheetHeader title={t(opened ? "edit_title" : "new")} onBack={onLeave} />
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
          <div className="grid grid-cols-2 gap-3">
            <FormField
              control={form.control}
              name="starts_on"
              render={({ field: { onChange, ...field } }) => (
                <FormItem>
                  <FormLabel>{t("field_starts")}</FormLabel>
                  <FormControl>
                    <OptionalInput
                      {...field}
                      type="date"
                      label={t("field_starts")}
                      onValueChange={(starts_on) => {
                        onChange(starts_on);
                        // A trip that begins later also ends later.
                        const end = opened && movedEnd(opened, starts_on);
                        if (end && !dirtyFields.ends_on)
                          form.setValue("ends_on", end);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="ends_on"
              render={({ field: { onChange, ...field } }) => (
                <FormItem>
                  <FormLabel>{t("field_ends")}</FormLabel>
                  <FormControl>
                    <OptionalInput
                      {...field}
                      type="date"
                      optional
                      label={t("field_ends")}
                      onValueChange={onChange}
                    />
                  </FormControl>
                  {!field.value && (
                    <FormDescription>{t("field_ends_hint")}</FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
          {hasMissions && isLater && (
            <FormField
              control={form.control}
              name="move"
              render={({ field: { value, onChange } }) => (
                <FormItem>
                  <div className="flex items-center justify-between gap-4">
                    <FormLabel className="text-md text-ink">
                      {t("field_move")}
                    </FormLabel>
                    <FormControl>
                      <Switch checked={value} onCheckedChange={onChange} />
                    </FormControl>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          <ChecklistField />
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
          disabled={isSubmitting}
        >
          {t(isSubmitting ? "saving" : "save")}
        </Button>
      </SheetFooter>
      <DiscardQuestion unsaved={() => changed && savedId === null} />
    </Form>
  );
}
