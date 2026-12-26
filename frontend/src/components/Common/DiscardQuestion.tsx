import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useBlocker } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/**
 * Asks before a form with unsaved work is left: by its buttons, by Escape, by a
 * tap on a mission, or by the browser's own back button.
 */
export function DiscardQuestion({ unsaved }: { unsaved: () => boolean }) {
  const { t } = useTranslation("mission");
  const blocker = useBlocker({
    shouldBlockFn: unsaved,
    enableBeforeUnload: unsaved,
    withResolver: true,
  });
  if (blocker.status !== "blocked") return null;
  return (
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
  );
}
