/**
 * Client-side Microsoft Entra session via MSAL (public client + PKCE).
 * Enabled when NEXT_PUBLIC_ENTRA_CLIENT_ID + NEXT_PUBLIC_ENTRA_TENANT_ID set.
 * Tokens are id_tokens accepted by verifyEntraToken on the server
 * (dual-auth alongside Firebase during the migration window).
 */
"use client";

import { PublicClientApplication, InteractionRequiredAuthError, type IPublicClientApplication, type AuthenticationResult } from "@azure/msal-browser";

const CLIENT_ID = process.env.NEXT_PUBLIC_ENTRA_CLIENT_ID;
const TENANT_ID = process.env.NEXT_PUBLIC_ENTRA_TENANT_ID;

let pcaPromise: Promise<IPublicClientApplication> | null = null;

export function entraSignInEnabled(): boolean {
  return Boolean(CLIENT_ID && TENANT_ID);
}

function getPca(): Promise<IPublicClientApplication> {
  if (!pcaPromise) {
    const pca = new PublicClientApplication({
      auth: {
        clientId: CLIENT_ID!,
        authority: `https://login.microsoftonline.com/${TENANT_ID}`,
        redirectUri: `${window.location.origin}/sign-in`,
      },
      cache: { cacheLocation: "localStorage" },
    });
    pcaPromise = pca.initialize().then(() => pca);
  }
  return pcaPromise;
}

const OIDC_SCOPES = ["openid", "profile", "email"];

export interface EntraSession {
  idToken: string;
  email: string;
  name: string;
  oid: string;
}

export async function signInWithEntra(): Promise<EntraSession> {
  const pca = await getPca();
  const result: AuthenticationResult = await pca.loginPopup({ scopes: OIDC_SCOPES });
  return sessionFromResult(result);
}

let ssoSilentAttempted = false;

/** Silent token for API calls — refreshes from MSAL's cached refresh token. */
export async function getEntraIdToken(): Promise<string | null> {
  if (!entraSignInEnabled() || typeof window === "undefined") return null;
  try {
    const pca = await getPca();
    const account = pca.getActiveAccount() ?? pca.getAllAccounts()[0];
    if (!account) return null;
    if (!pca.getActiveAccount()) pca.setActiveAccount(account);
    try {
      const result = await pca.acquireTokenSilent({ scopes: OIDC_SCOPES, account });
      return result.idToken ?? null;
    } catch (err) {
      // Refresh token expired or revoked — if the Entra session cookie is still
      // alive, a hidden-iframe ssoSilent mints a fresh token without interrupting
      // the user. Only retried once per page load; callers treat null as
      // session-expired when the session flag is set.
      if (err instanceof InteractionRequiredAuthError && !ssoSilentAttempted) {
        ssoSilentAttempted = true;
        try {
          const result = await pca.ssoSilent({ scopes: OIDC_SCOPES, loginHint: account.username });
          if (result.account) pca.setActiveAccount(result.account);
          return result.idToken ?? null;
        } catch {
          return null;
        }
      }
      return null;
    }
  } catch {
    return null;
  }
}

export async function signOutEntra(): Promise<void> {
  if (!entraSignInEnabled() || typeof window === "undefined") return;
  try {
    const pca = await getPca();
    const account = pca.getActiveAccount() ?? pca.getAllAccounts()[0];
    if (account) await pca.logoutPopup({ account });
  } catch {
    // best effort — local session flags are cleared by the caller
  }
}

export async function hasEntraAccount(): Promise<boolean> {
  if (!entraSignInEnabled() || typeof window === "undefined") return false;
  const pca = await getPca();
  return pca.getAllAccounts().length > 0;
}

function sessionFromResult(result: AuthenticationResult): EntraSession {
  const claims = (result.idTokenClaims ?? {}) as Record<string, unknown>;
  return {
    idToken: result.idToken,
    email:
      (typeof claims.preferred_username === "string" && claims.preferred_username) ||
      (typeof claims.email === "string" && claims.email) ||
      result.account?.username ||
      "",
    name: (typeof claims.name === "string" && claims.name) || result.account?.name || "",
    oid: (typeof claims.oid === "string" && claims.oid) || result.account?.localAccountId || "",
  };
}
