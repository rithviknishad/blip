/** The calendar date in a timezone, `YYYY-MM-DD`. */
export function dateInTimezone(instant: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year").padStart(4, "0")}-${get("month")}-${get("day")}`;
}

/** Minutes since midnight in a timezone, or else in the device's. */
export function minuteOfDay(instant: Date, timezone?: string) {
  const [hour, minute] = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(instant)
    .split(":")
    .map(Number);
  return hour * 60 + minute;
}

/** "09:30" the way the user's language writes it, such as "9:30 AM". */
export function timeText(time: string, language: string) {
  const [hour, minute] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(language, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(Date.UTC(2024, 0, 1, hour, minute));
}
