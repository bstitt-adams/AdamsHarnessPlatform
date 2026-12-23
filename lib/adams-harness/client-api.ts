"use client";

import { auth } from "@/lib/firebase";
import { getEntraIdToken } from "@/lib/auth/entra-session";
import { hasSessionFlag, redirectToSignIn } from "@/lib/auth/session-guard";

export async function adamsFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  // On direct loads/refreshes, wait for Firebase to restore the persisted session.
  await auth?.authStateReady();
  const user = auth?.currentUser;
  let token: string | null | undefined;
  try {
    token = user ? await user.getIdToken() : undefined;
  } catch {
    token = undefined;
  }
  if (!token) token = await getEntraIdToken();
  if (!token) {
    if (hasSessionFlag()) {
      redirectToSignIn();
      throw new Error("Your session has expired — please sign in again.");
    }
    throw new Error("Not signed in");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(path, { ...init, headers });
}

export async function adamsFetchJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await adamsFetch(path, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof data?.error === "string" ? data.error : `Request failed (${response.status})`,
    );
  }
  return data as T;
}
