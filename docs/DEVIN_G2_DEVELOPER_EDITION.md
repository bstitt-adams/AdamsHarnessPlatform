# Devin on Even G2
n> The authority model below (glasses only stage a request) is superseded by [WEARABLES_AGENT_CONSOLE.md](WEARABLES_AGENT_CONSOLE.md), where paired glasses can reply to agents and start work.

## A second screen for Brian Stitt

**Use the glasses to know when to return to the editor.** The first useful question is not "Can I code on a 576 x 288 display?" It is "Does Devin need me yet?" Start with a tethered Blade proof of concept, then move the same interaction to the camera-free Even G2.

Adams Electric | Developer edition | December 2026

### One real development scenario

While testing Documents, Brian notices that finding reports saved this week takes too many steps. A tap stages a predefined request: add a Recent reports shortcut that preserves access controls and handles date boundaries. Brian reads the exact prompt at the workstation. Only there can he authorize a new Devin Cloud session. He can then step away and check whether the session needs input or a pull request is available.

| Keep on the glasses | Keep at the workstation |
|---|---|
| Module, short intent, stage request | Edit scope, confirm repository, review costs and authorize work |
| Session state, input requested, PR number | Respond to Devin, review files, run tests and inspect screenshots |
| Future: verified CI and deployment status | Approve merge, deployment or rollback; manage access and secrets |

### What is delivered

- **Blade:** native Android project source for a USB bench client. No Android toolchain was available during this review; APK compilation and physical testing remain open.
- **Even G2:** Even Hub project, a packaged offline demonstration and a workstation-connected simulator mode. The offline package needs no network, microphone or camera permission.
- **Bridge:** local Node service, demo by default. Optional real Devin Cloud session watching or one explicitly confirmed task. No paid session was started in verification.
- **Not implemented:** free-form voice requests, direct control of this IDE conversation, GitHub checks, Azure deployment monitoring or a hosted Adams service. Demo events are labeled and synthetic.

## The same interaction on two devices

The Blade and the G2 simulator share a workstation card. The standalone G2 package uses the same seven states locally. A single tap advances the demo. In live mode it stages a fixed draft or checks status; it does not approve the work.

### Example screens

1. **Draft:** Documents / Add a Recent reports filter.
2. **Awaiting review:** prompt ready on PC. No session yet.
3. **Working:** Devin is editing. No action needed.
4. **Needs input:** return to the PC to clarify the time range.
5. **Pull request:** review the diff. PR #42 is fictional.
6. **Checks failed:** inspect the date boundary test at the workstation.
7. **Review ready:** checks passed in the simulation. No merge or deployment.

### Why the G2 is the destination

The Blade gives you an independent Android display and hardware controls. The G2 uses a phone WebView and the Even Hub bridge to render a binocular green display. It cannot install a Blade APK. Share the interaction, status vocabulary and test cases, not the user interface binary.

The [G2 display contract](https://hub.evenrealities.com/docs/build/display) uses positioned containers rather than a browser page on the lens. The prototype sends four text lines. No source code, API keys, employee records or raw agent transcripts belong on the lens.

## Step 1 / Prove it on the Blade

### Start the workstation demo

Use Node 22.13+ on 22.x or Node 24+ and npm. Open PowerShell at the Adams Platform repository root. The prototype has its own dependencies and is excluded from the Azure Docker build.

```powershell
Set-Location .\prototypes\devin-hud
npm ci
npm test
npm start
```

Open `http://127.0.0.1:4186` in a desktop browser. Leave the terminal running. Click the card to rehearse the transitions. The server is not the Adams web application and does not require its database or local environment file.

### Build the Android app

1. Install Android Studio with Android SDK 35, Build Tools, Platform-Tools and JDK 17. Open the `blade` directory. The sample uses Android Gradle Plugin 8.7.3; configure Gradle 8.9 locally or generate its wrapper with an installed compatible Gradle. No wrapper is included. See [Android compatibility](https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes).
2. Use the [Vuzix ADB guide](https://support.vuzix.com/docs/enable-adb-debugging-on-the-vuzix-blade). In Gesture mode open System > About and swipe forward seven times. Enable debugging, attach a data cable and approve the workstation.
3. In a second PowerShell window in `prototypes\devin-hud`, check for API 22. Only use this loopback transport on the original Blade in the lab.

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l
& $adb shell getprop ro.build.version.sdk
& $adb reverse tcp:4186 tcp:4186
```

Run `app` from Android Studio. Tap to advance, use Back to leave. Disconnect USB: the card should clear to OFFLINE. Restore the reverse mapping after reconnect. Remove it with `& $adb reverse --remove tcp:4186` and disable debugging after testing. This app does not need the scanner, Play Services or a camera.

## Step 2 / Move the workflow to Even G2

### Verify the shared workstation session

With the bridge running, use a second terminal in `prototypes/devin-hud`:

```powershell
npx --yes @evenrealities/evenhub-simulator@0.9.5 http://127.0.0.1:4186
```

Single-tap to advance. A click on the Blade or browser should reach the connected simulator on its next five-second refresh. Double-tap requests the Even Hub exit confirmation. Test while the plugin is foregrounded: do not depend on a background WebView timer for notifications.

### Install a private offline demonstration

```powershell
npm run package:g2
```

The output is `Adams-Devin.ehpk`. The CLI stamped minimum app version 2.2.10 for SDK 0.0.16. Pair the G2 with the Even app, update firmware, sign in to Even Hub, enable developer mode and follow [private testing and packaging](https://hub.evenrealities.com/docs/ship/packaging). Register an available package ID under the correct developer account before private distribution. Enroll the test account, upload a private build and install it through the app. No vendor upload or publication was performed.

**The package is a self-contained rehearsal.** Running it does not connect your phone to the PC. `127.0.0.1` on a phone refers to the phone, not the workstation.

### Optional connected phone preview

For an approved development network only, configure an authenticated HTTPS reverse proxy to the local bridge. Forward only `/`, `/hud.js` and `/card`, retain Origin and rewrite Host to `127.0.0.1:4186`. Set `HUD_PREVIEW_ORIGIN` to the exact HTTPS origin before starting the bridge. Use [Even Hub QR preview](https://hub.evenrealities.com/docs/get-started/quickstart/first-app) with `https://YOUR-APPROVED-HOST/?mode=preview`. The phone scans the QR. Validate WebView authentication and network policy with fixtures first. No proxy is installed here. Do not expose this bench service publicly.

## Step 3 / Connect Devin deliberately

There are two different Devin products involved. This project uses the [Devin Cloud v3 API](https://docs.devin.ai/api-reference/v3/usage-examples). It does not attach to this open local Devin CLI conversation. For local-only work, use the workstation prompt as a handoff to your editor or `devin --prompt-file <reviewed-file>`; that manual route has no automatic status feed.

### Start with read-only monitoring

1. Obtain organization approval and the least-privileged credential for the intended session. Use a secure workstation environment to provide `DEVIN_ORG_ID` and `DEVIN_API_KEY`. Never place them in the app manifest, APK, QR code or frontend bundle.
2. Stop the demo with Ctrl+C. Select an existing authorized session. In the prototype directory, after building, run:

```powershell
$env:DEVIN_SESSION_ID = "<existing Devin Cloud session ID>"
node bridge.js --live
```

The bridge polls `GET /v3/organizations/{org_id}/sessions/{session_id}` when a client is active, at most once per 15 seconds. The card shows session status, an attention indicator or an Adams PR number. An outage means unknown, not success. Restart in demo mode with `npm start`.

### Creating a separate coding task

Only when approved for billable work, start interactive live mode without a session ID. A tap displays the fixed Documents task in the terminal. Type `CANCEL` to reject it. Typing `START` calls [Create Session](https://docs.devin.ai/api-reference/v3/sessions/post-organizations-sessions) with a requested five-ACU cap. A new process does not remember prior attempts. Check Devin Cloud before restarting after an ambiguous response.

The prompt names `bstitt-adams/AdamsHarnessPlatform` and asks for a PR only. A prompt is not an access boundary. Restrict the Devin integration to the intended repo, protect `main`, withhold production permissions and check the billing policy. Do not select the unrelated legacy `origin`. No automatic approval, arbitrary command execution, merge or Azure update is provided by the bridge.

## From bench demo to Adams integration

The next platform feature should be a **developer inbox**, not a shell on a face-mounted device. Each change should have one record linking the original request to its PR, checks and verified deployment. A developer can then tell whether an update is merely proposed, under review or actually available to users.

| Proposed source | Verified event | What appears on the G2 |
|---|---|---|
| Adams authenticated developer inbox | Draft accepted by Brian, scope and repository recorded | Request number and module |
| Devin Cloud | Session running, waiting for input or stopped | Working or return to PC |
| GitHub | PR head SHA and required checks for that SHA | Review ready or checks failed |
| Azure build | Image digest tied to the merged commit | Built, not yet live |
| Azure Container Apps | Correct web image, healthy revision, expected traffic and smoke check | Live revision or rollout incomplete |

### Suggested Adams endpoints, not implemented routes

- `GET /api/developer-hud/v1/cards`: return only the signed-in developer's current short cards with timestamp and expiry. Never expose cloud credentials or unfiltered provider data.
- `POST /api/developer-hud/v1/drafts`: accept a named task template and structured parameters. Store an idempotency key, member and project. Do not pass arbitrary voice text to a command interpreter.
- `POST /api/developer-hud/v1/drafts/{id}/approve`: workstation only. Recheck developer permission, current version, cost and repo scope. Reconcile provider results before retrying.

For a production G2 build, add only the approved API origin to the [network permission list](https://hub.evenrealities.com/docs/build/networking), verify CORS, enroll the phone and enforce device revocation. Use a private notification build for background attention. Do not rely on the development proxy for production.

## Acceptance and rollout

### Suggested two-week engineering pilot

| Time | Work | Pass condition |
|---|---|---|
| Days 1-2 | Blade build and bench test | Read all cards without clipping; cancel and unplug without stale data. |
| Days 3-4 | G2 simulator and private offline build | Repeat the seven states and exit; check fit, brightness and reading comfort on real hardware. |
| Day 5 | Existing Devin session only | Match the PC status within 30 seconds under normal foreground conditions. Zero new sessions. |
| Days 6-7 | Controlled new task | One approved request creates one session. Cancel and duplicate taps cause no duplicate work. |
| Days 8-9 | Validate phone path and draft design | Test loss of access, network failure and reconnection with no secrets or raw transcripts on screen. |
| Day 10 | Decide on hosted pilot | Compare against ordinary desktop notifications. Proceed only if the G2 reduces unnecessary checks without missing an intervention. |

### What to add next

1. **Task templates:** Recent reports, receipt grouping regression, asset-source mismatch, map overlay issue and documentation update. Start with non-production changes.
2. **Private alerts:** only notify for input required, review ready or a failed check. Silence repetitive progress notifications and support quiet hours.
3. **Voice drafting:** use [Even Hub audio APIs](https://hub.evenrealities.com/docs/build/device-apis) only with explicit microphone permission and consent. Push-to-talk creates a draft, never an approval. Display the transcription on the phone for correction.
4. **Deployment proof:** correlate the GitHub merge SHA with the Azure image digest. A finished Devin session or closed PR is never evidence that the website changed.

**Evidence boundary:** workstation tests used synthetic statuses, mocked API calls and the [official simulator](https://hub.evenrealities.com/docs/test/simulator). Physical fit, network compatibility, enterprise distribution and real AI requests require separate acceptance. This project does not change the running Adams website.
