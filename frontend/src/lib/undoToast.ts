import type { UndoHandle } from "@/commands";
import { commandErrorText } from "@/lib/commandErrors";
import i18n from "i18next";
import { toast } from "sonner";

const UNDO_TIME_MS = 8000;

/**
 * Says what was done and offers to take it back. `failed` is for what did not work,
 * where a part may still have been done.
 */
export function toastWithUndo(
  message: string,
  undo: UndoHandle | null,
  how?: "failed",
) {
  (how === "failed" ? toast.error : toast)(message, {
    duration: UNDO_TIME_MS,
    action: undo && {
      label: i18n.t("hud:undo"),
      onClick: () => {
        void undo().then((result) => {
          if (result.ok) toast(i18n.t("hud:undone"));
          else toast.error(commandErrorText(result.error));
        });
      },
    },
  });
}
