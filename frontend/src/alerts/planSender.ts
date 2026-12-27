/** Waits this long after a change, so that a request with five of them is one plan. */
export const SETTLE_MS = 500;
export const MINUTE_MS = 60_000;

/** Decides when a plan leaves: soon after a change, and at most once a minute. */
export function createPlanSender(send: () => void) {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function run() {
    clearTimeout(timer);
    timer = undefined;
    last = Date.now();
    send();
  }

  return {
    /** Something has changed. */
    want() {
      if (timer !== undefined) return;
      const pause = last + MINUTE_MS - Date.now();
      timer = setTimeout(run, Math.max(SETTLE_MS, pause));
    },
    /**
     * The phone goes into the pocket, and nothing runs there. What is not sent yet
     * goes now, also within the minute: the next alert may depend on it.
     */
    hurry() {
      if (timer !== undefined) run();
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
