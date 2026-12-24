# Adams Blade — Vuzix Blade field app

Single APK for the original Vuzix Blade (Android 5.1.1, API 22, 480x480 HUD).
Pure Java, programmatic UI. QR decoding runs in-app (ZXing `core`,
`QRCodeReader` + `TRY_HARDER`) on a Camera1 preview with a targeting
reticle — the bundled firmware scanner (ZXing 4.7.0 intent) proved too
slow on the fixed-focus camera and ignores `barcode2_types`.

## Modes

| Menu | What it does |
|---|---|
| **Badge Scan** | Tap opens the in-app camera scanner (auto-decodes continuously, no capture tap) → validates the code → `GET {BASE_URL}/api/public/worker/{id}` → swipe LEFT/RIGHT through certification cards. Tap rescans; DPAD_UP injects the `demo-worker` fixture badge; BACK returns to the menu. |
| **Devin HUD** | Polls `http://127.0.0.1:4186/card` every 5s over `adb reverse` (same bridge as `prototypes/devin-hud`). Tap advances the demo / stages the live draft. |

## Build

Prerequisites on this PC (installed via winget + cmdline-tools):

- JDK 17 (`C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot`)
- Android SDK at `%LOCALAPPDATA%\Android\Sdk` (platform-tools, android-35, build-tools 35)
- Gradle wrapper included — no global Gradle needed

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
cd prototypes\adams-blade
.\gradlew.bat assembleDebug assembleProd
```

Outputs (both signed with the debug key — installable, not for distribution):

| APK | BASE_URL | Use |
|---|---|---|
| `app\build\outputs\apk\debug\app-debug.apk` | `http://127.0.0.1:4186` (fixture via adb reverse) | Bench testing, no prod calls |
| `app\build\outputs\apk\prod\app-prod.apk` | production Adams Platform | Real hardhat badges |

## Bench test over USB (no network on the Blade)

```powershell
# 1. Start the fixture bridge (repo root)
cd prototypes\devin-hud
npm ci; npm start          # serves /card and /api/public/worker/{id}

# 2. Enable ADB on the Blade (Settings > System > About, swipe fwd x7, Dev Options)
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l          # must show a "device", not "unauthorized"
& $adb shell getprop ro.build.version.sdk   # expect 22
& $adb reverse tcp:4186 tcp:4186

# 3. Install the debug build
& $adb install -r ..\adams-blade\app\build\outputs\apk\debug\app-debug.apk
```

Then on the glasses: **Adams Blade → Badge Scan → tap** → scan any QR containing
`demo-worker` (print one, or display `demo-worker` as a QR/text on your monitor and
scan that). `revoked` → revoked card; anything else → NOT FOUND. Devin HUD shows
the same demo cards as the G2 simulator. Clean up after testing:

```powershell
& $adb reverse --remove tcp:4186
```

## Live badge test (production APK)

```powershell
& $adb install -r app\build\outputs\apk\prod\app-prod.apk
```

The Blade needs working Wi-Fi + HTTPS to the Azure host. If TLS fails on the
old OS, stay on the debug build + `adb reverse` to a local `next dev` — do not
relax certificate validation.

## Acceptance (from docs/VUZIX_BLADE_PLAN.md P0)

- 20 scans incl. expired, missing, revoked, unreadable badges
- 0 wrong identities; no stale results after disconnect
- ≥18/20 readable badges within two attempts; median <5s scan→card
- Battery drain over 30 min; glare; input errors
- Safety + IT approve before any field progression

## Constraints

- DPAD/trackball input only — no touch coordinates; all flows are key-driven
- `usesCleartextTraffic="true"` is set for the local fixture; the prod build
  still enforces normal TLS validation (cleartext only matters for `127.0.0.1`)
- Debug builds only — never distribute; disable ADB on the device when done
