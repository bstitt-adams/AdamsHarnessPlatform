# Configuring the Teams platform bot (Jarvis)

A per-user Teams chatbot with parity to the Telegram platform bot. Each sender
is resolved by their Entra OID (`activity.from.aadObjectId` →
`teamMembers.entraOid`) — non-admins get the personal `my-*` modules, admins
get the full catalog. Writes still require the `/confirm <nonce>` step.

The conversational layer is a **Hermes-managed profile** (`p/teamsbot`):
intent interpretation and Jarvis reply-voicing run there, so prompt/model
changes ship via Hermes config — no app redeploy.

## Architecture

```
Teams → Bot Framework → POST /api/teams/messages (JWT-verified)
      → lib/teams-platform.ts (actorFor: aadObjectId → teamMember → actor)
      → lib/platform-bot/engine.ts (shared with Telegram)
        → Hermes /p/teamsbot profile (intent JSON + reply voicing)
        → module read/count/propose → nonce /confirm
      → reply via serviceUrl (app client_credentials token)
```

Audit collections: `teamsPlatformUpdates` (dedup), `teamsPlatformCommands`
(pending confirms), `teamsPlatformEvents` (read/write audit).

## Step 1 — App registration

1. Entra admin center → **App registrations → New registration**:
   name `AdamsPlatform-TeamsBot`, **single tenant**.
2. Note the **Application (client) ID**.
3. **Certificates & secrets → New client secret** → copy the value.

## Step 2 — Azure Bot resource

1. Azure portal → **Create a resource → Azure Bot**.
2. Type of app: **Single Tenant**; link it to the app registration from step 1.
3. After creation → **Configuration → Messaging endpoint**:
   `https://adams-platform.delightfulground-f63f4c08.eastus2.azurecontainerapps.io/api/teams/messages`
4. **Channels → Microsoft Teams** → enable.

## Step 3 — Platform secrets doc

Create `platformSecrets/teams` in the data store (or via a migration):

```json
{ "enabled": true, "platformDataEnabled": true,
  "appId": "<client id>", "tenantId": "140fce1c-…", "appSecret": "<secret>" }
```

## Step 4 — Hermes profile

Point the interpreter at the dedicated profile (or let it default to
`{apiRoot}/p/teamsbot`):

- `TEAMS_PLATFORM_INTERPRETER_URL` (optional override)
- `TEAMS_PLATFORM_INTERPRETER_API_KEY` (defaults to the shared Hermes key)

The profile's system prompt and model live in Hermes — update them there.

## Step 5 — Teams app package

1. In `teams-app/manifest.json` replace **both** `TEAMS_BOT_APP_ID` values with
   the app registration's client id (`id` and `bots[0].botId`).
2. Zip `manifest.json` + `color.png` + `outline.png` (files at zip root).
3. Teams Admin Center → **Teams apps → Manage apps → Upload new app** (org
   catalog), or sideload from a Teams client for testing.

## Identity notes

- Users resolve automatically once `teamMembers.entraOid` matches their Entra
  OID (already populated for Entra sign-ins). Unlinked senders get a clear
  "not linked" reply.
- Role comes from the `users` doc: `admin`/`superadmin` see the full module
  catalog; everyone else sees only `my-tasks`, `my-assets`, `my-training`,
  `my-orders`, `my-ideas`.

## Local testing

Teams requires a public HTTPS endpoint — use a devtunnel/ngrok URL as the
Azure Bot messaging endpoint during development, or test against the deployed
container app.
