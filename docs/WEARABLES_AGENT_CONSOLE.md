# Wearables agent console

Smart glasses as a remote console for Devin and Hermes. The Vuzix Blade and the
Even G2 run different clients on one server contract, `/api/wearables/v1`, hosted
by the Adams Platform so the glasses work anywhere they have internet.

This supersedes the authority model in `DEVIN_G2_DEVELOPER_EDITION.md`. There,
glasses could only stage a request and the workstation authorized it. Here,
paired glasses can reply to agents, approve Hermes actions, and start new
Devin sessions and Hermes runs from dictated text.

## What each device does

| | Vuzix Blade | Even G2 |
|---|---|---|
| Client | Android app, `prototypes/adams-blade` | Even Hub web app, `prototypes/devin-hud` |
| Network | Its own Wi-Fi | Through the phone's Even app |
| Pairing | Scan the QR with the camera | Type the code in the Even app |
| Voice | `AudioRecord`, tap to stop | `audioControl` PCM stream, tap to stop |
| Alerts | Background service, polls every 20 s | Only while the app is open |
| Move / select / back | Swipe / tap / two-finger tap | Swipe / tap / double tap |

The G2 is not an Android device, so the clients share no code.

## Server

| Route | Purpose |
|---|---|
| `POST /pair` | One-time code for a device token |
| `GET /feed` | Alerts plus recent Devin sessions and Hermes runs |
| `GET /sessions/{agent}/{id}?cols=&rows=&page=` | Transcript, wrapped and paged server-side |
| `POST /sessions/{agent}/{id}/reply` | Answer an agent |
| `POST /sessions/{agent}/{id}/action` | Hermes `approve` / `deny` / `stop`; Devin `sleep` |
| `POST /drafts`, `POST /drafts/{id}/confirm` | Stage, then start, a new task |
| `POST /transcribe` | WAV body (16 kHz mono, 60 s maximum) to text |
| `POST /notes` | Save a Platform Development task |

Code: `lib/wearables/` (policy, tokens, formatting, alerts, store, service),
`lib/devin/client.ts`, `app/api/wearables/v1/`, and the admin page at
`/portal/admin/wearables` backed by `app/api/admin/wearables`.

Devin sessions come from the Devin v3 API for the whole organization. Hermes
runs are only the ones started from glasses, because the platform tracks those
itself.

## Controls

- **Off by default.** `platformSettings/global.wearables.enabled` is the kill
  switch; while off, pairing and every device call return 403.
- **Pairing codes** are 10 characters, single use, valid for 5 minutes, and
  pairing is limited to 5 attempts a minute per address.
- **Device tokens** are stored as a SHA-256 hash, expire after 30 days and can be
  revoked. One active device per kind; pairing a replacement revokes the old one.
- **Starting work is two steps.** The dictated text is shown on the glasses and
  nothing starts until it is confirmed. A failed start is never retried.
- **Spend caps:** `max_acu_limit` per Devin session (default 5) and a daily cap on
  sessions started from glasses (default 10).
- **Prompt wrapper:** every dictated prompt is scoped to one repository and told
  to open a pull request and not merge, deploy, email or touch production data.
  A prompt is not an access boundary: repository permissions and branch
  protection are the real limits.
- **Audit:** each action is written to `wearableEvents` and listed on the admin page.

Anyone holding paired glasses can use them until the device is revoked.

## Setup

1. Portal > Admin > Wearables: save the Devin service user key (needs
   `UseDevinSessions`, `ManageOrgSessions`, `ViewOrgSessions`) and the
   organization ID, then turn wearables on.
2. For the G2, set `WEARABLES_CORS_ORIGINS` to the origin the Even app's WebView
   sends. The Blade needs no CORS.
3. Speech uses the platform's existing OpenAI key (`whisper-1`).
4. Pair: **Pair a device** shows the QR and the code.

## Bench testing without spending credits

`prototypes/devin-hud/bridge.js` serves the same contract from memory
(`wearables-fixture.js`): three canned sessions, pairing code `DEM0000000`,
and a fixed transcription.

```powershell
cd prototypes\devin-hud; npm ci; npm start
adb reverse tcp:4186 tcp:4186          # Blade debug build; PAIR > Up
npx @evenrealities/evenhub-simulator@0.9.5 "http://127.0.0.1:4186/?code=DEM0000000"
```

Tests: `npx tsx --test lib/wearables/wearables.test.ts` and
`node --test prototypes/devin-hud/bridge.test.js`.

## Not verified

- No live Devin session or Hermes run has been started through this API.
- Hermes approval relies on `pending_controls` in the run status; that shape is
  taken from the Hermes docs and has not been exercised.
- G2 audio is assumed to be 16 kHz 16-bit mono PCM. No physical G2 was tested.
- Devin does not report failed checks on a pull request, so there is no
  "checks failed" alert.

## Later

Devin CLI/Desktop hooks to alert on local sessions, the ACP WebSocket for live
streaming, Vuzix fixed voice commands, Devin Review and schedules, and Hermes
as an Even AI custom agent.
