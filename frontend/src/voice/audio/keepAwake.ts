/**
 * Keeps the screen on until the returned function is called. The browser lets go
 * when the page is hidden, so it asks again when the page returns. Without support,
 * or with a low battery, the screen goes off as always.
 */
export async function keepAwake(): Promise<() => void> {
  if (!("wakeLock" in navigator)) return () => undefined;
  let lock: WakeLockSentinel | null = null;
  let wanted = true;

  const ask = async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const next = await navigator.wakeLock.request("screen");
      if (wanted) lock = next;
      else await next.release();
    } catch {
      // Refused. The conversation works without it.
    }
  };
  document.addEventListener("visibilitychange", ask);
  await ask();

  return () => {
    wanted = false;
    document.removeEventListener("visibilitychange", ask);
    lock?.release().catch(() => undefined);
    lock = null;
  };
}
