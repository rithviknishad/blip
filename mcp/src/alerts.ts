/** What the phone tells follows the day, also when an agent has changed it (ADR 0028). */
import type { Day, Session } from "./world.ts";
import alertApi from "@/alerts/alertApi";
import { planOf } from "@/alerts/plan";
import type { AlertRules } from "@/alerts/types";

/** Those of a new account. A key can't read the settings, but the answer has them. */
const FIRST: AlertRules = {
  minutes_before: 15,
  quiet_from: "22:00",
  quiet_to: "07:00",
};

/** Sends the alerts of the coming days, made with the engine that the app has too. */
async function sendPlan({ api }: Session, day: Day) {
  const send = (rules: AlertRules) =>
    api.call(alertApi.plan, { body: planOf(day, rules) });
  const saved = await send(FIRST);
  const names = ["minutes_before", "quiet_from", "quiet_to"] as const;
  if (names.some((name) => saved[name] !== FIRST[name])) await send(saved);
}

/** The day after a change, once the phone knows about it. */
export async function dayAfter(session: Session): Promise<Day> {
  const day = await session.day();
  // The change is done, whatever happens here. The app sends its plan when it opens,
  // and until then the API sends nothing about a mission that has changed.
  await sendPlan(session, day).catch(() => undefined);
  return day;
}
