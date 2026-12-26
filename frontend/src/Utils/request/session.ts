/**
 * The signed-in session: two tokens in localStorage.
 *
 * - The app is signed in while it has a refresh token. Nothing has to load
 *   first, so it opens offline, and an expired access token is not a sign-out.
 * - Only a 401 from the refresh endpoint ends the session. A dropped network,
 *   a 500 or a rate limit never deletes a token.
 */
import { getConfig } from "@/config";
import { STORAGE_KEYS } from "@/lib/storage";
import type { TokenPair } from "@/types/auth/auth";
import authApi from "@/types/auth/authApi";
import { reportOnline } from "@/Utils/request/connectivity";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import { readErrors, REQUEST_TIMEOUT_MS } from "@/Utils/request/utils";

type Listener = () => void;
const listeners = new Set<Listener>();

export function getAccessToken() {
  return localStorage.getItem(STORAGE_KEYS.access);
}

function getRefreshToken() {
  return localStorage.getItem(STORAGE_KEYS.refresh);
}

export function isSignedIn() {
  return getRefreshToken() !== null;
}

/** Calls back after a sign-in or sign-out, not after a silent refresh. */
export function subscribeSession(listener: Listener) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Another tab signed in or out, and this one follows. Otherwise it would go on
 * showing the missions of a session that has ended, and save them again.
 */
window.addEventListener("storage", ({ key, oldValue, newValue }) => {
  const changed =
    key === null || // everything was cleared
    (key === STORAGE_KEYS.refresh &&
      (oldValue === null) !== (newValue === null));
  if (changed) listeners.forEach((listener) => listener());
});

function store(tokens: TokenPair) {
  localStorage.setItem(STORAGE_KEYS.access, tokens.access);
  localStorage.setItem(STORAGE_KEYS.refresh, tokens.refresh);
}

export function startSession(tokens: TokenPair) {
  store(tokens);
  listeners.forEach((listener) => listener());
}

export function endSession() {
  const wasSignedIn = isSignedIn();
  localStorage.removeItem(STORAGE_KEYS.access);
  localStorage.removeItem(STORAGE_KEYS.refresh);
  if (wasSignedIn) listeners.forEach((listener) => listener());
}

async function requestNewTokens(failedAccess: string | null) {
  const refresh = getRefreshToken();
  if (!refresh) throw new HTTPError(401, []);
  // Another tab may have refreshed while this one waited for the lock.
  if (getAccessToken() && getAccessToken() !== failedAccess) return;

  let response: Response;
  try {
    response = await fetch(getConfig().api_url + authApi.refresh.path, {
      method: authApi.refresh.method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ refresh }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    reportOnline(false);
    throw new NetworkError(error);
  }
  reportOnline(true);

  if (response.ok) {
    store((await response.json()) as TokenPair);
    return;
  }
  const error = new HTTPError(response.status, await readErrors(response));
  if (response.status === 401) endSession();
  throw error;
}

let inFlight: Promise<void> | undefined;

/**
 * Gets a new token pair. Calls made at the same time share one request, and
 * tabs take turns, because each refresh token works only once.
 *
 * `failedAccess` is the access token that the server just refused.
 */
export function refreshSession(failedAccess: string | null): Promise<void> {
  inFlight ??= (
    navigator.locks
      ? navigator.locks.request("blip-refresh", () =>
          requestNewTokens(failedAccess),
        )
      : requestNewTokens(failedAccess)
  ).finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}
