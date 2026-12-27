import { dispatch, type CommandInput } from "@/commands";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import { getConnection } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import type { WorldChapter } from "@/world/types";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

type Changes = Omit<CommandInput<"update_chapter">, "chapter_id">;

/** What the buttons of a chapter do. Each resolves to whether it worked. */
export function useChapterActions({ id, title }: WorldChapter) {
  const { t } = useTranslation("chapter");
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const lastAdd = useRef<Promise<unknown>>(Promise.resolve());

  /**
   * The list as it is on the server. A command replaces the whole list, so an old one
   * would take away what an agent has added since this page was opened.
   */
  async function currentList() {
    const chapters = queries.chapters();
    if (getConnection() === "online")
      await queryClient
        .fetchQuery({ ...chapters, staleTime: 0 })
        .catch(() => undefined);
    // With what still waits on this device.
    return (
      queryClient
        .getQueryData(chapters.queryKey)
        ?.find((chapter) => chapter.id === id)?.checklist ?? []
    );
  }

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
    /**
     * One more thing to bring. It shows up in the list, so no notice says so. One after
     * another, so that the second one knows of the first.
     */
    add(text: string): Promise<boolean> {
      const added = lastAdd.current.then(async () => {
        const items = (await currentList()).map((item) => item.text);
        return change({ checklist: [...items, text] }, null);
      });
      lastAdd.current = added;
      return added;
    },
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
        // All of it or nothing: some of its missions may be gone already.
        await result.undo?.();
        toast.error(commandErrorText(result.error));
        return false;
      }
      toastWithUndo(t("deleted", { title }), result.undo);
      return true;
    },
  };
}
