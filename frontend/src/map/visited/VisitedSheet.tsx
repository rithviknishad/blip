import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  HudSheet,
  SheetBody,
  SheetFooter,
  SheetHeader,
} from "@/components/ui/hud-sheet";
import { Switch } from "@/components/ui/switch";
import { geoJsonOf, type Visited } from "@/map/visited/cells";
import { memory, memoryAtom } from "@/map/visited/memory";
import { useSizeLine } from "@/map/visited/VisitedRow";
import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const FILE = "blip-discovered.geojson";

/** Hands a file to the browser, which asks where it goes. Nothing is sent. */
function saveAsFile(visited: Visited) {
  const text = JSON.stringify(geoJsonOf(visited));
  const address = URL.createObjectURL(
    new Blob([text], { type: "application/geo+json" }),
  );
  const link = document.createElement("a");
  link.href = address;
  link.download = FILE;
  link.click();
  // Not at once: Safari reads it a moment later.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}

/** Where I was: how much it is, a switch, a file to take along, and delete. */
export function VisitedSheet() {
  const { t } = useTranslation(["visited", "common"]);
  const navigate = useNavigate();
  const now = useAtomValue(memoryAtom);
  const line = useSizeLine(now);
  const [asking, setAsking] = useState(false);
  const failed = () => void toast.error(t("failed"));
  const nothing = !now || now.visited.size === 0;

  const forget = async () => {
    setAsking(false);
    try {
      await memory.forget();
      toast(t("deleted"));
    } catch {
      failed();
    }
  };

  return (
    <main>
      <HudSheet
        label={t("title")}
        tall
        onClose={() => void navigate({ to: "/" })}
      >
        <SheetHeader
          title={t("title")}
          onBack={() => void navigate({ to: "/settings" })}
        />
        <SheetBody>
          <p role="status" className="min-h-6 pt-1.5 pb-4 text-lg">
            {line}
          </p>
          <div className="flex min-h-(--tap) items-center justify-between gap-4 border-t border-hud-line py-3">
            <span className="grid min-w-0 gap-0.5">
              <span className="font-medium">{t("record")}</span>
              <span className="text-sm text-ink-soft">{t("private")}</span>
            </span>
            <Switch
              aria-label={t("record")}
              checked={now?.recording ?? false}
              disabled={!now || now.broken}
              onCheckedChange={(on) =>
                void memory.setRecording(on).catch(failed)
              }
            />
          </div>
        </SheetBody>
        <SheetFooter>
          <Button
            className="flex-1"
            disabled={nothing}
            onClick={() => now && saveAsFile(now.visited)}
          >
            {t("export")}
          </Button>
          <Button
            variant="danger"
            disabled={nothing}
            onClick={() => setAsking(true)}
          >
            {t("delete")}
          </Button>
        </SheetFooter>
      </HudSheet>

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogTitle>{t("delete_ask")}</AlertDialogTitle>
          <AlertDialogDescription>{t("delete_body")}</AlertDialogDescription>
          <AlertDialogFooter>
            <Button variant="danger" onClick={() => void forget()}>
              {t("delete_yes")}
            </Button>
            <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
