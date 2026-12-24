# Adams smart glasses developer guide

## Blade setup on Windows

**First milestone:** display a local test card, read a synthetic badge and show the recorded date. No production credentials, admin account, payment information or real employee badge is required. This is an implementation guide, not an installed app. See the [comparison and rollout plan](SMART_GLASSES_REPORT.md).

### 1. Prepare the workstation and identify the model

1. Use an approved Windows development PC, a data-capable USB cable, a charged original Blade and isolated 2.4 GHz Wi-Fi. Stop if the battery is swollen, damaged or hot. Record OS build, serial in the asset inventory only, and whether the device says Blade, Upgraded or Blade 2.
2. Install [Android Studio](https://developer.android.com/studio), SDK Platform-Tools, Android SDK Platform and Build Tools matching the selected project. Use the project's Gradle wrapper and a compatible JDK. The current scanner sample uses JDK 17 and compile SDK 36. Use a separate Android project outside the Next.js build context.
3. On the Blade, in Gesture mode, open **Settings > System > About**. On the device information screen, swipe forward with one finger seven times. Open Dev Options and enable USB/ADB debugging per the [Vuzix procedure](https://support.vuzix.com/docs/enable-adb-debugging-on-the-vuzix-blade). Connect and accept only the approved workstation prompt.

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l
& $adb shell getprop ro.product.model
& $adb shell getprop ro.build.version.release
& $adb shell getprop ro.build.version.sdk
& $adb shell getprop ro.product.cpu.abi
& $adb shell wm size
```

Expect `device` rather than `unauthorized`, Android 5.1.1 / API 22 and the square Blade screen. If Studio uses a different SDK location, use the path in SDK Manager. If multiple devices appear, add `-s <device>` after `$adb` on device-specific commands. If absent, check cable, USB mode, Windows Device Manager and the approved driver.

### 2. Establish a baseline

Download the [original Blade device profile and UX resources](https://support.vuzix.com/docs/blade-downloads-3). Preview a 480 x 480 layout in Studio. Connect real hardware before evaluating optical contrast, field of view, battery, voice or scan quality. An emulator is not evidence of those capabilities.

**Working prototype:** `prototypes/adams-blade/` is a compiled, dependency-free Java app (menu → Badge Scan + Devin HUD) that follows every constraint in this section — programmatic DPAD UI, intent-based scanning, `minSdk 22`, vendored `sdk-barcode.jar` for constants only. Its README covers the winget/cmdline-tools toolchain setup used to build it and the `adb reverse` bench loop; use it as the reference implementation rather than starting from the Vuzix sample.

## Build the Android prototype

### 3. Set up a minimal app

Create an Empty Views Activity in Kotlin or Java using an internal ID such as `com.adamselectric.wear.bladepilot`. Start with framework `Activity`, XML and a single focusable card. Set the Blade build's `minSdk` to 22. Use a current compatible compile SDK, not an obsolete build chain. Check each dependency's manifest and runtime requirements. Do not force incompatible libraries to install.

**Important sample mismatch:** Vuzix's [BarcodeFromIntent Gradle file](https://github.com/Vuzix/Vuzix_Barcode_SDK_Sample/blob/master/BarcodeFromIntent/app/build.gradle) identifies Blade as SDK 22 and Blade 2 as 30, yet the sample reviewed sets `minSdkVersion 28`. It will not install unchanged on the original Blade. Prefer porting the intent call into the minimal app. Verify that the selected artifact and scanner both support API 22; changing one number cannot fix unsupported runtime APIs.

```kotlin
// App module, Kotlin DSL. Illustrative settings, not a full build file.
android {
    compileSdk = 36
    defaultConfig { minSdk = 22 }
}
dependencies {
    // Candidate used by the upstream intent sample. Verify on API 22.
    implementation("com.vuzix:sdk-barcode:2.0.0")
}
```

Configure `google()` and `mavenCentral()` in dependency resolution. Follow [Vuzix's repository instructions](https://support.vuzix.com/docs/installation-3) for JitPack, restricted to the needed Vuzix group. Older examples reference JCenter; avoid depending on it. Pin artifacts. [HUD ActionMenu 2.9.0](https://support.vuzix.com/docs/using-vuzix-hud-api-resources-and-packages-2) is optional, not a prerequisite for a text screen.

### 4. Build and run from the Android project directory

```powershell
.\gradlew.bat :app:dependencies --configuration debugRuntimeClasspath
.\gradlew.bat :app:assembleDebug
& $adb install -r .\app\build\outputs\apk\debug\app-debug.apk
```

Open the app from the launcher. Render `TRAINING ONLY / Fixture 17 / Next`. Verify select, previous, next, back and display sleep. For a no-camera build remove the scanner dependency and all recording actions. Disable debugging after the supervised development session. Never distribute debug builds to a fleet.

## Scan, speak and connect

### 5. Add scanning as an optional input

Use the [intent example](https://support.vuzix.com/docs/scanning-via-intent-1) and [Vuzix SDK notes](https://github.com/Vuzix/sdk-barcode). The external scanner handles the camera; the calling activity need not request direct camera permission for this path. Do not assume the older embedded scanner works on newer products.

```kotlin
// Inside the foreground activity; clear the previous card first.
val scan = Intent(ScannerIntent.ACTION)
if (scan.resolveActivity(packageManager) != null) {
    startActivityForResult(scan, 17)
} else {
    showManualSelection() // Adams fallback to implement
}
```

In `onActivityResult`, handle request 17, cancellation and null data. On `RESULT_OK` read `ScannerIntent.RESULT_EXTRA_SCAN_RESULT2` as `ScanResult2` per the pinned SDK. Test a printed QR, glare, curved surface and a damaged label. If unsupported, keep the fixture selector or have the phone scan. Never automatically open a scanned URL.

### 6. Connect only after local success

Add `android.permission.INTERNET` for a staging build. Validate the configured HTTPS host, port and exact `/worker/{code}` path. Reject extra segments, unexpected query/fragment and non-Adams hosts. Request the trusted API using the encoded code ID. Use normal certificate checks, a background thread, a short timeout and no automatic redirects. Never log full codes.

| Result | Screen behavior |
|---|---|
| 200 | Show minimal identity and a dated item. Missing date means unknown. Ignore late responses from a superseded scan. |
| 400 / 404 / 410 | Invalid, not found or revoked. Clear all prior fields. No cached success. |
| 429 / network / service error | Pause, display retry state, allow deliberate retry. A scan can write an audit event. |

### 7. Add commands, then dictation

Enable [Speech Recognition](https://support.vuzix.com/docs/can-i-use-voice-commands-to-control-the-blade) under Settings > Device. Test "Hello Vuzix", "Go Right" and "Go Back". Use [VuzixSpeechClient](https://support.vuzix.com/docs/working-with-the-vuzix-speech-sdk-3) for limited activity-specific commands. Keep touch operational during push-to-talk; audio recording interrupts command recognition. Test recovery after cancel, timeout and sleep.

## Shared API and test harness

### First build a fixture, not a production endpoint

Agree on a JSON Schema for a small card. Generate or validate TypeScript, Kotlin and C# models from it. This example is a **proposed test response** from the wearable layer, not the raw public worker payload. The clock and identities are synthetic.

```json
{
  "version": 1,
  "id": "demo-17",
  "kind": "training_record",
  "locale": "en-US",
  "title": "Training fixture 17",
  "lines": ["Lift course", "Recorded expiry: 2027-03-01"],
  "spoken": "Lift course. Date on file: March first, 2027.",
  "source": {"type": "fixture", "revision": "r3"},
  "asOf": "2026-12-23T14:00:00Z",
  "expiresAt": "2026-12-23T14:01:00Z",
  "actions": ["next", "dismiss"]
}
```

### Client contract

- Describe `display`, `camera`, `microphone`, `audioOut`, `input`, `tracking` and `network` at startup. Capabilities select rendering, **never permissions**. Recheck after unplugging, losing Bluetooth or changing firmware.
- Text: preserve negations, identifiers, dates and units; paginate without truncating critical fields. Audio: speak one short, non-sensitive sentence, repeat on demand. No output available: open the authenticated phone workflow.
- Camera-free: receive a manually selected ID instead of invoking a scanner. Spatial: show a head-relative card until an independently verified target and matching revision exist. No automatic world anchors.
- Translate input to `next`, `previous`, `repeat`, `dismiss` and `reviewOnPhone`. Do not bind a recording or final submission to a stray movement. On loss of focus or session, remove protected content.

### Server work in the Adams repository

Create a versioned server module and typed route handlers only after the fixture passes. Use the repository's Next.js guide, `requireUser`, existing member resolution and server-side scope checks. Keep app credentials on the managed host. Validate bodies, minimize fields and use `no-store`. Test duplicate submissions, superseded requests, expired cards, inaccessible sources and member changes. Deploy to staging before proposing any production change.

## Camera-free clients and industrial Android

### Even Realities G2

Use [Even Hub Quickstart](https://hub.evenrealities.com/docs/get-started/quickstart/index) and [First App](https://hub.evenrealities.com/docs/get-started/quickstart/first-app). Use a supported phone, Even app/account, developer mode and Node 22.13+ on 22.x or Node 24+. In a separate sandbox:

```sh
npm install -g @evenrealities/evenhub-cli @evenrealities/evenhub-simulator
npm create vite@latest adams-g2 -- --template vanilla-ts
cd adams-g2
npm install
npm install @evenrealities/even_hub_sdk
evenhub init
npm run dev
# Second terminal, using the actual local Vite port:
evenhub-simulator http://localhost:5173
```

Create the manifest and wait for the bridge before creating text containers. Use the [display contract](https://hub.evenrealities.com/docs/build/display), not HTML on the lenses. Test Next, Back and one caption update. Use the official QR preview on a trusted development LAN with fixture data; the **phone** scans it. Validate reconnect, BLE delay and brightness on hardware. The [simulator](https://hub.evenrealities.com/docs/test/simulator) does not replace installed private-build notification testing. Confirm outbound domain and private distribution policies.

### Vuzix Z100

Use [Ultralite SDK](https://support.vuzix.com/docs/overview-28) samples in Android Studio or Xcode. Android pairing uses Vuzix Connect; iOS uses the app's SDK. Send one line, receive a tap, clear on disconnect and restore only a current card. Keep speech, lookup and authentication on the phone. No Blade APK is installed on Z100.

### LX1 and M400

Create a new Android build variant. [LX1 guidance](https://support.vuzix.com/docs/getting-started-with-your-development-project-2) calls for button focus order and support for both landscape orientations. Use its published device profile and test both eyes. On M400, read the actual firmware API rather than assuming Android 13; see [M-series setup](https://support.vuzix.com/docs/getting-started-with-your-development-project). Demonstrate signed internal deployment, remote revocation, battery swap or restart recovery, and no residual data on reassignment. Require written support and mounting approval.

## Camera and voice clients

### Meta: Ray-Ban Gen 2, Display and supported Oakley models

1. Check [market and device eligibility](https://developers.meta.com/wearables/faq/). Register the organization and mobile app in Wearables Developer Center. Pair supported glasses to a compatible phone using the current Meta AI app and firmware. Establish a private testing channel and confirm distribution terms.
2. Android: use Android Studio, Maven Central and the [official Android repository](https://github.com/meta/meta-wearables-dat-android). Start with `mwdat-core` and add `mwdat-camera` or `mwdat-display` only as needed. Match sample versions and manifest requirements. iOS: use macOS, Xcode, Swift Package Manager and the [iOS repository](https://github.com/meta/meta-wearables-dat-ios). Register the app callback and permissions per platform.
3. Begin with the mock device tools. Prove registration, denial, disconnect and one photo on hardware. For standard Gen 2, play a short spoken test result and require review on phone. For Display, test one card, focus loss and actual wrist input. Do not assume display simulation or feature parity across releases.

### Rokid Glasses with display

Register on the [Rokid Open Platform](https://open.rokid.com/?lang=en) and obtain the regional sample and entitlement for the exact model. Start with CXR-L through the Rokid AI app if available; test display, audio and command channels individually. For independent Android work evaluate CXR-S on YodaOS-Sprite and CXR-M on mobile. Confirm signing, pairing and distribution before committing. Do not conflate Sprite with the separate YodaOS-Master spatial SDK. Gate: show a custom test card and return a tap or command without opening consumer AI.

### RayNeo X3 Pro

Confirm Creator Mode and access to the X3 Pro-compatible SDK. Follow the [Android quickstart](https://rayneo-en.gitbook.io/rayneo-devdoc/x-series/android-sdk/quick-start): Android Studio, Kotlin, ViewBinding, vendor AARs, launcher metadata, `Application` initialization via `MercurySDK.init()` and a `BaseMirrorActivity` layout. Install the sample and verify binocular alignment first. Use the dedicated Unity ARDK sample for tracking. Prove each camera permission and deployment channel on hardware.

### HTC VIVE Eagle

Pair with the current vendor phone app in an eligible market. Test built-in translation on synthetic material. Require a documented partner SDK and redistribution rights before any custom integration. Until then use independent Adams phone screens, not XR Elite code or an assumed camera API.

## Spatial clients and release checklist

### XREAL

Follow [Unity setup](https://docs.xreal.com/Getting%20Started%20with%20XREAL%20SDK) and [version notes](https://developer.xreal.com/download/). Use a compatible Unity LTS with Android Build Support, SDK, NDK and JDK. The reviewed guide lists Unity 2021.3, 2022.3 or 6000.0 LTS, Android SDK 31+, minimum Android 10 and ARM64/IL2CPP. Match the editor to the actual package. Install XR Plug-in Management and XREAL's Unity package.

Run the supplied HelloMR scene on Beam Pro before adding a model. For One series 6DoF, connect Eye, update firmware and use a supporting SDK such as 3.1.0. For supported Android phone hosts check ControlGlasses requirements. Record host and firmware; validate tracking loss, recovery, data disclosures and diagnostic logs.

### VITURE

Start with a [compatible video host](https://www.viture.com/compatibility) and a USB-C DisplayPort Alt Mode connection. Prove mirroring before requesting USB sensor permissions. For native integration, use the [Glasses C SDK](https://www.viture.com/developer/glasses-sdk/glasses) binaries and headers matching Windows x64, macOS ARM64, supported Linux or Android ABI. Verify device PID. Run provider create, init, start, stop, shutdown and destroy in the sample. Test hot-unplug. Add rotation first and use positional tracking only on a supported model such as Luma Ultra. Evaluate Chromium/WebAssembly separately; do not assume all native features in the browser.

### HTC VIVE XR Elite

Install Unity with the vendor-supported editor and target modules, XR Plug-in Management, OpenXR and the [VIVE OpenXR plugin](https://developer.vive.com/resources/openxr/unity/tutorials/setup-and-installation/getting-started-with-openxr/). Choose Android standalone or PC deliberately. Run validation, configure the rig and controllers, and deploy a training scene. The documented [passthrough configuration extension](https://developer.vive.com/resources/openxr/unity/tutorials/passthrough/setting-passthrough-configuration/) lists standalone XR Elite with plugin 2.5.0+; do not assume streaming parity.

### Definition of ready for a controlled trial

Record model, firmware, host OS, dependency lockfile, approved permissions, data destination, signing owner and rollback procedure. Replay the same fixtures on every client: valid, unknown, revoked, expired, disconnected, wrong site, translated and oversized. Demonstrate clearing the display and audio on handoff. Obtain written IT, Safety and site approval. Keep the phone-only alternative available.
