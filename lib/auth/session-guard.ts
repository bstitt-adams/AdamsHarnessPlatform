"use client";

/**
 * Session-state guard shared by the API clients.
 *
 * The sign-in page records `sessionStorage.adams_authenticated = "true"` for
 * every successful sign-in (Firebase, Entra, demo). When that flag is set but
 * no token can be produced (MSAL silent-acquire failure, revoked Firebase
 * session, cleared cache), every /api/data call fails silently with 403/401.
 * These helpers detect that state and route the user back to /sign-in.
 */

/** True when this tab recorded a successful sign-in (excluding demo sessions). */
export function hasSessionFlag(): boolean {
  if (typeof window === "undefined") return false;
  return (
    sessionStorage.getItem("adams_authenticated") === "true" &&
    !sessionStorage.getItem("adams_demo_role")
  );
}

/**
 * The UI believes a session exists but no token is available — the refresh
 * token expired or the session was revoked. Clear the flag and redirect to
 * /sign-in once instead of spamming 401/403s. Only fires under /portal so
 * anonymous visitors on public pages are untouched.
 */
export function redirectToSignIn(): void {
  if (typeof window === "undefined") return;
  if (!window.location.pathname.startsWith("/portal")) return;
  sessionStorage.removeItem("adams_authenticated");
  const url = new URL("/sign-in", window.location.origin);
  url.searchParams.set("expired", "1");
  window.location.assign(url.toString());
}
