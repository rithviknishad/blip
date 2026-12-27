import alertApi from "@/alerts/alertApi";
import { alertDevice, alertSettings } from "@/alerts/device";
import { takeDoneTaps } from "@/alerts/doneTaps";
import { planOf } from "@/alerts/plan";
import { createPlanSender, MINUTE_MS } from "@/alerts/planSender";
import type { AlertTap } from "@/alerts/serviceWorker";
import { completedTitleAtom } from "@/atoms/hud";
import { dispatch } from "@/commands";
import { useSignedIn } from "@/hooks/useSignedIn";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import { router } from "@/router";
import { useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { callApi } from "@/Utils/request/query";
import { queryClient } from "@/Utils/request/queryClient";
import { HTTPError } from "@/Utils/request/types";
import { useWaiting } from "@/Utils/request/waiting";
import { useQuery } from "@tanstack/react-query";
import i18n from "i18next";
import { getDefaultStore } from "jotai";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

/** An app that stays open sends the plan again now and then: its 7 days move on. */
const AGAIN_MS = 60 * MINUTE_MS;

/** Everything about alerts that runs while the app is open. Draws nothing. */
export function Alerts() {
  return useSignedIn() ? <WhileSignedIn /> : null;
}

function WhileSignedIn() {
  usePlan();
  useTaps();
  return null;
}

/**
 * The plan of the day as this device sees it, with everything the server has. Null
 * while something is missing.
 */
function currentPlan() {
  const missions = queryClient.getQueryData(queries.missions().queryKey);
  const places = queryClient.getQueryData(queries.places().queryKey);
  const events = queryClient.getQueryData(queries.events().queryKey);
  const me = queryClient.getQueryData(queries.me().queryKey);
  const rules = queryClient.getQueryData(alertSettings.queryKey);
  if (!missions || !places || !events || !me || !rules) return null;
  const now = new Date();
  const { timezone } = me;
  return planOf(
    { now: now.toISOString(), timezone, missions, places, events },
    rules,
  ).filter(
    // The app has just said "Unlocked" on this screen. Saying it twice is noise.
    ({ kind, at }) => kind !== "opens" || Date.parse(at) > now.getTime(),
  );
}

/** Sends the plan when the app opens and after each change of the day. */
function usePlan() {
  const online = useOnline();
  const { count: waiting } = useWaiting();
  const missions = useQuery(queries.missions());
  const places = useQuery(queries.places());
  const events = useQuery(queries.events());
  const me = useQuery(queries.me());
  const settings = useQuery(alertSettings);
  // Tells the server about this browser, if it shows alerts.
  const device = useQuery(alertDevice);

  // A plan made of an old copy would take the place of a better one, such as an
  // agent's. And the server does not know what still waits here.
  const ready =
    online &&
    waiting === 0 &&
    [missions, places, events, me].every(
      (query) => query.isFetchedAfterMount,
    ) &&
    ((settings.data?.devices ?? 0) > 0 || device.data?.state === "on");

  const sender = useRef<ReturnType<typeof createPlanSender>>(null);
  useEffect(() => {
    const own = createPlanSender(() => {
      const plan = currentPlan();
      if (!plan) return;
      callApi(alertApi.plan, { body: plan })
        // It has the settings as they are now. With others, the plan is made again.
        .then((saved) =>
          queryClient.setQueryData(alertSettings.queryKey, saved),
        )
        .catch((error: unknown) => {
          // Without a connection, `ready` starts it again.
          if (error instanceof HTTPError && error.status >= 500) own.want();
        });
    });
    sender.current = own;
    const onHide = () => {
      if (document.visibilityState === "hidden") own.hurry();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      own.stop();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    sender.current?.want();
    const timer = setInterval(() => sender.current?.want(), AGAIN_MS);
    return () => clearInterval(timer);
  }, [
    ready,
    missions.data,
    places.data,
    events.data,
    me.data,
    settings.data?.minutes_before,
    settings.data?.quiet_from,
    settings.data?.quiet_to,
  ]);
}

/** A tap on a notification, while the app is open or as it opens. */
function useTaps() {
  useEffect(() => {
    void finishTapped();
    const worker = navigator.serviceWorker as
      ServiceWorkerContainer | undefined;
    const onMessage = ({ data }: MessageEvent<AlertTap | undefined>) => {
      if (data?.type !== "blip-alert") return;
      const { mission_id: missionId } = data;
      if (missionId)
        void router.navigate({
          to: "/missions/$missionId",
          params: { missionId },
        });
      else void router.navigate({ to: "/" });
      void finishTapped();
    };
    worker?.addEventListener("message", onMessage);
    return () => worker?.removeEventListener("message", onMessage);
  }, []);
}

/** "Done" in a notification finishes the mission as the button of its card does. */
async function finishTapped() {
  const taps = await takeDoneTaps().catch(() => []);
  for (const { mission_id, occurrence_date } of taps) {
    const [missions, events] = await Promise.all([
      queryClient.ensureQueryData(queries.missions()),
      queryClient.ensureQueryData(queries.events()),
    ]);
    const undone = new Set(events.map(({ reverts }) => reverts));
    const already = events.some(
      (event) =>
        event.verb === "completed" &&
        event.mission === mission_id &&
        event.occurrence_date === occurrence_date &&
        !undone.has(event.id),
    );
    if (already) continue;
    const result = await dispatch(
      "complete",
      { mission_id, occurrence_date },
      { source: "map" },
    );
    if (!result.ok) {
      toast.error(commandErrorText(result.error));
      continue;
    }
    const title = missions.find(({ id }) => id === mission_id)?.title ?? "";
    getDefaultStore().set(completedTitleAtom, title);
    toastWithUndo(i18n.t("mission:completed_notice", { title }), result.undo);
  }
}
