import { Switch } from "@/components/ui/switch";
import { memoryAtom } from "@/map/visited/memory";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

/**
 * Part of the question before a sign-out. Where I was stays on this device,
 * unless this is switched on. Not there when there is nothing to delete.
 */
export function ForgetToo({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation("visited");
  if (!useAtomValue(memoryAtom)?.visited.size) return null;
  return (
    <div className="mt-3 flex min-h-(--tap) items-center justify-between gap-4 border-t border-hud-line pt-3">
      <span>{t("sign_out_too")}</span>
      <Switch
        aria-label={t("sign_out_too")}
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}
