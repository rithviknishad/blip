// Adapted from ohcnetwork/care_fe (src/lib/router/auth.ts), MIT License,
// Copyright (c) 2024 Open Healthcare Network.
import authApi from "@/types/auth/authApi";
import query from "@/Utils/request/query";
import { endSession, isSignedIn } from "@/Utils/request/session";
import { redirect, type ParsedLocation } from "@tanstack/react-router";

/** Only a path inside the app, so a link cannot send the user elsewhere. */
export function safeRedirect(target: string | undefined) {
  if (!target?.startsWith("/") || /^\/[/\\]/.test(target)) return "/";
  return target.startsWith("/login") ? "/" : target;
}

/**
 * Guard of `_app`. It only looks for a saved session and never waits for the
 * network, so the app opens offline and with an expired access token.
 */
export function requireUser({ location }: { location: ParsedLocation }) {
  if (isSignedIn()) return;
  throw redirect({
    to: "/login",
    search: location.href === "/" ? {} : { redirect: location.href },
    replace: true,
  });
}

/** Guard of `_public`. */
export function requireAnonymous({
  search,
}: {
  search: { redirect?: string };
}) {
  if (!isSignedIn()) return;
  throw redirect({ href: safeRedirect(search.redirect), replace: true });
}

/** Ends the session on the server if it can be reached, and here always. */
export async function signOut() {
  try {
    await query(authApi.logout)();
  } catch {
    // The tokens are removed from this device either way.
  }
  endSession();
}
