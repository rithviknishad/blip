import { dispatch, type CommandInput } from "@/commands";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import type { WorldChapter } from "@/world/types";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

type Changes = Omit<CommandInput<"update_chapter">, "chapter_id">;

/** What the buttons of a chapter do. Each resolves to whether it worked. */
export function useChapterActions({ id, title, checklist }: WorldChapter) {
  const { t } = useTranslation("chapter");
  const [busy, setBusy] = useState(false);

  async function change(changes: Changes, notice: string | null) {
    setBusy(true);
    const result = await dispatch(
      "update_chapter",
      { chapter_id: id, ...changes },
      { source: "form" },
    );
    setBusy(false);
    if (!result.ok) {
      const [field] = result.error.fields;
      toast.error(
        field ? t(field.message as never) : commandErrorText(result.error),
      );
      return false;
    }
    if (notice) toastWithUndo(notice, result.undo);
    return true;
  }

  return {
    busy,
    focus: () => change({ focus: true }, t("focused", { title })),
    end: () => change({ ended: true }, t("ended", { title })),
    reopen: () => change({ ended: false }, t("reopened", { title })),
    /** One more thing to bring. It shows up in the list, so no notice says so. */
    add: (text: string) =>
      change(
        { checklist: [...checklist.map((item) => item.text), text] },
        null,
      ),
    async remove(with_missions: boolean) {
      setBusy(true);
      const result = await dispatch(
        "delete_chapter",
        { chapter_id: id, with_missions },
        // The question was asked already, with the choice about the missions.
        { source: "form", confirm: () => Promise.resolve(true) },
      );
      setBusy(false);
      if (!result.ok) {
        toast.error(commandErrorText(result.error));
        return false;
      }
      toastWithUndo(t("deleted", { title }), result.undo);
      return true;
    },
  };
}
