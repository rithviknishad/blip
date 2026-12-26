import { mapThemeSettingAtom, type MapTheme } from "@/atoms/map";
import { aiOnAtom, startFlatAtom } from "@/atoms/settings";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { HudSheet, SheetBody, SheetHeader } from "@/components/ui/hud-sheet";
import { Segments } from "@/components/ui/segments";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { signOut } from "@/lib/router/auth";
import { cn } from "@/lib/utils";
import type { UserRead } from "@/types/user/user";
import userApi from "@/types/user/userApi";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { callApi } from "@/Utils/request/query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useAtom } from "jotai";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const money = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
});

/** A row of the sheet: the name on the left, the control on the right. */
const rowClass = "flex min-h-(--tap) items-center justify-between gap-4";

/** Every zone of the platform. The user's own is added when it is missing. */
function zonesWith(saved: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes(saved) ? zones : [saved, ...zones];
}

/** Look, timezone, AI and signing out. Packet 1M. */
export function SettingsSheet() {
  const { t } = useTranslation(["settings", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const ids = { look: useId(), timezone: useId(), ai: useId() };
  const [askSignOut, setAskSignOut] = useState(false);

  const [look, setLook] = useAtom(mapThemeSettingAtom);
  const [startFlat, setStartFlat] = useAtom(startFlatAtom);
  const [aiOn, setAiOn] = useAtom(aiOnAtom);

  const { data: me } = useQuery(queries.me());
  // Read each time the sheet opens, not from the 15 s cache.
  const aiStatus = useQuery({
    ...queries.aiStatus(),
    refetchOnMount: "always",
  });
  const status = aiStatus.isError ? undefined : aiStatus.data;

  const zones = useMemo(() => zonesWith(me?.timezone ?? ""), [me?.timezone]);

  const close = () => void navigate({ to: "/" });

  const leave = async () => {
    await signOut();
    await navigate({ to: "/login", replace: true });
  };

  const saveTimezone = async (timezone: string) => {
    const meKey = queries.me().queryKey;
    const previous = queryClient.getQueryData<UserRead>(meKey);
    const setTimezone = (value: string) =>
      queryClient.setQueryData<UserRead>(meKey, (old) =>
        old ? { ...old, timezone: value } : old,
      );
    setTimezone(timezone);
    try {
      const saved = await callApi(userApi.updateMe, { body: { timezone } });
      queryClient.setQueryData<UserRead>(meKey, saved);
    } catch {
      if (previous) setTimezone(previous.timezone);
      toast.error(t("common:errors.server"));
    }
  };

  const aiWord = (): string => {
    if (!aiOn) return t("ai_off");
    if (status?.text === "limit_reached") return t("ai_limit");
    if (status?.text === "ready") return t("ai_ready");
    return t("ai_off");
  };

  return (
    <HudSheet label={t("title")} tall onClose={close}>
      <SheetHeader title={t("title")} />
      <SheetBody>
        <ConnectionNote />

        <div className="grid gap-5 pt-1.5">
          <section aria-labelledby={ids.look} className="grid gap-2">
            <p id={ids.look} className="text-sm text-ink-soft">
              {t("look")}
            </p>
            <Segments
              aria-labelledby={ids.look}
              value={look}
              onValueChange={(value: MapTheme | "auto") => setLook(value)}
              options={[
                { value: "auto", label: t("look_auto") },
                { value: "day", label: t("look_day") },
                { value: "sunset", label: t("look_sunset") },
                { value: "night", label: t("look_night") },
              ]}
            />
          </section>

          <div className={rowClass}>
            <span>{t("start_flat")}</span>
            <Switch
              aria-label={t("start_flat")}
              checked={startFlat}
              onCheckedChange={setStartFlat}
            />
          </div>

          <section aria-labelledby={ids.ai} className="grid gap-2">
            <div className={rowClass}>
              <span className="grid min-w-0 gap-0.5">
                <span id={ids.ai}>{t("ai")}</span>
                {online && status && (
                  <span className="text-sm text-ink-soft">
                    {`${aiWord()}, ${t("ai_spend", {
                      spent: money.format(status.spent_this_month),
                      limit: money.format(status.monthly_limit),
                    })}`}
                  </span>
                )}
              </span>
              <Switch
                aria-label={t("ai_on")}
                checked={aiOn}
                onCheckedChange={setAiOn}
              />
            </div>
            <p className="text-sm text-ink-soft">{t("privacy")}</p>
          </section>

          <fieldset
            disabled={!online}
            className="group m-0 grid min-w-0 gap-2 border-0 p-0"
          >
            <p id={ids.timezone} className="text-sm text-ink-soft">
              {t("timezone")}
            </p>
            <Select
              aria-labelledby={ids.timezone}
              className="group-disabled:opacity-50"
              value={me?.timezone ?? null}
              onValueChange={(timezone) => void saveTimezone(timezone)}
              options={zones.map((zone) => ({
                value: zone,
                label: zone.replaceAll("_", " "),
              }))}
            />
          </fieldset>

          <Link to="/places" className={cn(rowClass, "rounded-md focus-ring")}>
            <span>{t("places")}</span>
          </Link>

          <button
            type="button"
            disabled={!online}
            onClick={() => setAskSignOut(true)}
            className={cn(
              rowClass,
              "w-full rounded-md text-left focus-ring disabled:opacity-50",
            )}
          >
            <span className="grid min-w-0 gap-0.5">
              <span className="text-danger">{t("sign_out")}</span>
              <span className="text-sm text-ink-soft">{t("sign_out_all")}</span>
            </span>
          </button>

          <p className="text-center text-xs text-ink-soft">
            {t("version", {
              version: import.meta.env.VITE_VERSION ?? "dev",
            })}
          </p>
        </div>

        <AlertDialog open={askSignOut} onOpenChange={setAskSignOut}>
          <AlertDialogContent>
            <AlertDialogTitle>{t("sign_out")}</AlertDialogTitle>
            <AlertDialogDescription>{t("sign_out_all")}</AlertDialogDescription>
            <AlertDialogFooter>
              <Button variant="danger" onClick={() => void leave()}>
                {t("sign_out")}
              </Button>
              <AlertDialogCancel>
                {t("common:actions.cancel")}
              </AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetBody>
    </HudSheet>
  );
}
