import { noticingAtom } from "@/ai/side-missions/memory";
import { alertDevice } from "@/alerts/device";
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
import { useWaiting } from "@/Utils/request/waiting";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useAtom } from "jotai";
import { ChevronRightIcon } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const money = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
});

/** One row of the sheet: a line above it, and its controls on one line. */
const block = "grid gap-2 border-t border-hud-line py-3";
const inline = "flex min-h-(--tap) items-center justify-between gap-4";
const name = "font-medium";

/** Every zone of the platform. The user's own is added when it is missing. */
function zonesWith(saved: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes(saved) ? zones : [saved, ...zones];
}

/** Look, timezone, AI and signing out. Packet 1M. */
export function SettingsSheet() {
  const { t } = useTranslation([
    "settings",
    "agents",
    "alerts",
    "area",
    "suggest",
    "common",
  ]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const waiting = useWaiting();
  const ids = { look: useId(), timezone: useId(), ai: useId() };
  const [askSignOut, setAskSignOut] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set when the user signs out, so an answer still on its way changes nothing.
  const left = useRef(false);

  const [look, setLook] = useAtom(mapThemeSettingAtom);
  const [startFlat, setStartFlat] = useAtom(startFlatAtom);
  const [aiOn, setAiOn] = useAtom(aiOnAtom);
  const [noticing, setNoticing] = useAtom(noticingAtom);

  const { data: me } = useQuery(queries.me());
  // With AI off the app asks nothing of the AI, so no status request either.
  // Read each time the sheet opens, not from the 15 s cache.
  const aiStatus = useQuery({
    ...queries.aiStatus(),
    enabled: aiOn,
    refetchOnMount: "always",
  });
  const status = aiStatus.isError ? undefined : aiStatus.data;
  const { data: device } = useQuery(alertDevice);

  const zones = useMemo(() => (me ? zonesWith(me.timezone) : []), [me]);

  const close = () => void navigate({ to: "/" });

  const leave = async () => {
    left.current = true;
    await waiting.discard();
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
    setSaving(true);
    setTimezone(timezone);
    try {
      const saved = await callApi(userApi.updateMe, { body: { timezone } });
      if (!left.current) queryClient.setQueryData<UserRead>(meKey, saved);
    } catch {
      if (left.current) return;
      if (previous) setTimezone(previous.timezone);
      toast.error(t("common:errors.server"));
    } finally {
      setSaving(false);
    }
  };

  const aiLine = (): string | null => {
    if (!aiOn) return t("ai_off");
    if (!online || !status) return null;
    const word =
      status.text === "limit_reached"
        ? t("ai_limit")
        : status.text === "ready"
          ? t("ai_ready")
          : t("ai_off");
    const spend = t("ai_spend", {
      spent: money.format(status.spent_this_month),
      limit: money.format(status.monthly_limit),
    });
    return `${word}, ${spend}`;
  };
  const line = aiLine();

  return (
    <main>
      <HudSheet label={t("title")} tall onClose={close}>
        <SheetHeader title={t("title")} />
        <SheetBody>
          <ConnectionNote cannot={t("common:connection.no_settings")} />

          <div className="grid pt-1.5">
            <section data-row aria-labelledby={ids.look} className={block}>
              <p id={ids.look} className={name}>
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

            <div data-row className={block}>
              <div className={inline}>
                <span className={name}>{t("start_flat")}</span>
                <Switch
                  aria-label={t("start_flat")}
                  checked={startFlat}
                  onCheckedChange={setStartFlat}
                />
              </div>
            </div>

            <div data-row className={block}>
              <Link
                to="/settings/alerts"
                className={cn(inline, "rounded-md focus-ring")}
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className={name}>{t("alerts:title")}</span>
                  {device && (
                    <span className="text-sm text-ink-soft">
                      {device.state === "on" ? t("alerts:on") : t("alerts:off")}
                    </span>
                  )}
                </span>
                <ChevronRightIcon
                  aria-hidden
                  className="size-4.5 shrink-0 text-ink-faint"
                />
              </Link>
            </div>

            <section data-row aria-labelledby={ids.ai} className={block}>
              <div className={inline}>
                <span className="grid min-w-0 gap-0.5">
                  <span id={ids.ai} className={name}>
                    {t("ai")}
                  </span>
                  {line && (
                    <span className="text-sm text-ink-soft">{line}</span>
                  )}
                </span>
                <Switch
                  aria-label={t("ai_on")}
                  checked={aiOn}
                  onCheckedChange={setAiOn}
                />
              </div>
              <p className="text-sm text-ink-soft">{t("privacy")}</p>
              {aiOn && (
                <div className={inline}>
                  <span className="grid min-w-0 gap-0.5">
                    <span>{t("suggest:setting")}</span>
                    <span className="text-sm text-ink-soft">
                      {t("suggest:setting_hint")}
                    </span>
                  </span>
                  <Switch
                    aria-label={t("suggest:setting")}
                    checked={noticing}
                    onCheckedChange={setNoticing}
                  />
                </div>
              )}
            </section>

            <div data-row className={block}>
              <fieldset
                disabled={!online || !me || saving}
                className="group/zone m-0 grid min-w-0 gap-2 border-0 p-0"
              >
                <p id={ids.timezone} className={name}>
                  {t("timezone")}
                </p>
                <Select
                  aria-labelledby={ids.timezone}
                  className="group-disabled/zone:opacity-50"
                  value={me?.timezone ?? null}
                  onValueChange={(timezone) => void saveTimezone(timezone)}
                  options={zones.map((zone) => ({
                    value: zone,
                    label: zone.replaceAll("_", " "),
                  }))}
                />
              </fieldset>
            </div>

            <div data-row className={block}>
              <Link
                to="/places"
                className={cn(inline, "rounded-md focus-ring")}
              >
                <span className={name}>{t("places")}</span>
                <ChevronRightIcon
                  aria-hidden
                  className="size-4.5 text-ink-faint"
                />
              </Link>
            </div>

            <div data-row className={block}>
              <Link
                to="/settings/areas"
                className={cn(inline, "rounded-md focus-ring")}
              >
                <span className={name}>{t("area:title")}</span>
                <ChevronRightIcon
                  aria-hidden
                  className="size-4.5 text-ink-faint"
                />
              </Link>
            </div>

            <div data-row className={block}>
              <Link
                to="/settings/agents"
                className={cn(inline, "rounded-md focus-ring")}
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className={name}>{t("agents:title")}</span>
                  <span className="text-sm text-ink-soft">
                    {t("agents:hint")}
                  </span>
                </span>
                <ChevronRightIcon
                  aria-hidden
                  className="size-4.5 shrink-0 text-ink-faint"
                />
              </Link>
            </div>

            <div data-row className={block}>
              <button
                type="button"
                disabled={!online}
                onClick={() => setAskSignOut(true)}
                className={cn(
                  inline,
                  "w-full rounded-md text-left focus-ring disabled:opacity-50",
                )}
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className={cn(name, "text-danger")}>
                    {t("sign_out")}
                  </span>
                  <span className="text-sm text-ink-soft">
                    {t("sign_out_all")}
                  </span>
                </span>
              </button>
            </div>

            <p className="pt-2 text-center text-xs text-ink-soft">
              {t("version", {
                version: import.meta.env.VITE_VERSION ?? "dev",
              })}
            </p>
          </div>

          <AlertDialog open={askSignOut} onOpenChange={setAskSignOut}>
            <AlertDialogContent>
              <AlertDialogTitle>{t("sign_out")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("sign_out_all")}
                {waiting.count > 0 && (
                  <span className="mt-2 block text-warn">
                    {t("common:connection.sign_out_loses", {
                      count: waiting.count,
                    })}
                  </span>
                )}
              </AlertDialogDescription>
              <AlertDialogFooter>
                <Button
                  variant="danger"
                  disabled={!online}
                  onClick={() => void leave()}
                >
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
    </main>
  );
}
