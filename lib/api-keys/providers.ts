/**
 * Registry of third-party API credentials managed from
 * Settings → Integrations → API Keys.
 *
 * Secrets live in platformSecrets/{provider} (admin-secure, never returned to
 * the browser); non-secret config (baseUrl, clientId) lives in
 * platformSettings/global.{provider}.
 */

export interface ApiKeyFieldDef {
  key: string;
  label: string;
  placeholder?: string;
  secret: boolean;
}

export interface ApiKeyProviderDef {
  label: string;
  description: string;
  fields: ApiKeyFieldDef[];
}

export const API_KEY_PROVIDERS: Record<string, ApiKeyProviderDef> = {
  jamf: {
    label: "JamF Pro",
    description: "Apple device management — OAuth client credentials from JamF Pro → Settings → API Roles and Clients.",
    fields: [
      { key: "baseUrl", label: "Base URL", placeholder: "https://yourorg.jamfcloud.com", secret: false },
      { key: "clientId", label: "Client ID", placeholder: "API client ID", secret: false },
      { key: "clientSecret", label: "Client Secret", placeholder: "API client secret", secret: true },
    ],
  },
  ninjaone: {
    label: "NinjaOne",
    description: "RMM / endpoint management — OAuth client credentials from NinjaOne → Administration → Apps → API.",
    fields: [
      { key: "baseUrl", label: "Base URL", placeholder: "https://app.ninjarmm.com", secret: false },
      { key: "clientId", label: "Client ID", placeholder: "OAuth client ID", secret: false },
      { key: "clientSecret", label: "Client Secret", placeholder: "OAuth client secret", secret: true },
    ],
  },
  sitedocs: {
    label: "SiteDocs",
    description: "Safety management — API token from SiteDocs account settings. Powers the worker/certification sync.",
    fields: [
      { key: "apiKey", label: "API Key", placeholder: "SiteDocs API token", secret: true },
      { key: "baseUrl", label: "Base URL", placeholder: "https://api-1.sitedocs.com", secret: false },
    ],
  },
};

export type ApiKeyProvider = keyof typeof API_KEY_PROVIDERS;

export function isApiKeyProvider(v: string): v is ApiKeyProvider {
  return v in API_KEY_PROVIDERS;
}
