import { noticingAtom } from "@/ai/side-missions/memory";
import { alertDevice } from "@/alerts/device";
import { mapThemeSettingAtom, type MapTheme } from "@/atoms/map";
import { aiOnAtom, startFlatAtom } from "@/atoms/settings";
import { aheadAtom } from "@/components/Area/auto/memory";
import { ConnectionNote } from "@/components/Common/ConnectionNote";
import {
  Group,
  LinkRow,
  Row,
  RowName,
  SwitchRow,
} from "@/components/Settings/rows";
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
import { signOut } from "@/lib/router/auth";
import { ForgetToo } from "@/map/visited/ForgetToo";
import { memory } from "@/map/visited/memory";
import { VisitedRow } from "@/map/visited/VisitedRow";
import { SoundRows } from "@/sound/SoundRows";
import type { UserRead } from "@/types/user/user";
import userApi from "@/types/user/userApi";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { callApi } from "@/Utils/request/query";
import { useWaiting } from "@/Utils/request/waiting";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useAtom } from "jotai";
import { useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const money = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
});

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
    "visited",
    "common",
  ]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const waiting = useWaiting();
  const ids = { look: useId(), timezone: useId() };
  const [askSignOut, setAskSignOut] = useState(false);
  const [forgetToo, setForgetToo] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set when the user signs out, so an answer still on its way changes nothing.
  const left = useRef(false);

  const [look, setLook] = useAtom(mapThemeSettingAtom);
  const [startFlat, setStartFlat] = useAtom(startFlatAtom);
  const [ahead, setAhead] = useAtom(aheadAtom);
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
    try {
      if (forgetToo) await memory.forgetAndClose();
    } catch {
      return void toast.error(t("visited:failed"));
    }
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

          <Group title={t("group_map")}>
            <Row className="flex-wrap gap-y-1 pb-3">
              <RowName id={ids.look} name={t("look")} />
              <Segments
                className="basis-full"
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
            </Row>
            <SwitchRow
              name={t("start_flat")}
              checked={startFlat}
              onCheckedChange={setStartFlat}
            />
            <LinkRow to="/settings/areas" name={t("area:title")} />
            <SwitchRow
              name={t("area:ahead")}
              checked={ahead}
              onCheckedChange={setAhead}
            />
            <VisitedRow />
          </Group>

          <Group title={t("group_blip")}>
            <SwitchRow
              name={t("ai")}
              label={t("ai_on")}
              hint={line}
              checked={aiOn}
              onCheckedChange={setAiOn}
            />
            {aiOn && (
              <SwitchRow
                name={t("suggest:setting")}
                hint={t("suggest:setting_hint")}
                checked={noticing}
                onCheckedChange={setNoticing}
              />
            )}
            <LinkRow
              to="/settings/alerts"
              name={t("alerts:title")}
              hint={
                device &&
                (device.state === "on" ? t("alerts:on") : t("alerts:off"))
              }
            />
            <SoundRows />
            <LinkRow
              to="/settings/agents"
              name={t("agents:title")}
              hint={t("agents:hint")}
            />
          </Group>
          <p className="pt-2 text-sm text-ink-soft">{t("privacy")}</p>

          <Group title={t("group_you")}>
            <LinkRow to="/places" name={t("places")} />
            <Row>
              <RowName id={ids.timezone} name={t("timezone")} />
              <fieldset
                disabled={!online || !me || saving}
                className="group/zone m-0 min-w-0 border-0 p-0"
              >
                <Select
                  aria-labelledby={ids.timezone}
                  // As quiet as the other rows: the word itself opens the list.
                  className="h-(--tap) border-0 bg-transparent px-0 text-ink-soft group-disabled/zone:opacity-50"
                  value={me?.timezone ?? null}
                  onValueChange={(timezone) => void saveTimezone(timezone)}
                  options={zones.map((zone) => ({
                    value: zone,
                    label: zone.replaceAll("_", " "),
                  }))}
                />
              </fieldset>
            </Row>
            <div data-row>
              <button
                type="button"
                disabled={!online}
                onClick={() => setAskSignOut(true)}
                className="flex min-h-13 w-full items-center rounded-md text-left font-medium text-danger focus-ring disabled:opacity-50"
              >
                {t("sign_out")}
              </button>
            </div>
          </Group>

          <p className="pt-3 text-center text-xs text-ink-faint">
            {t("version", {
              version: import.meta.env.VITE_VERSION ?? "dev",
            })}
          </p>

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
              <ForgetToo checked={forgetToo} onCheckedChange={setForgetToo} />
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
