# Adams Electric field pilot: original Vuzix Blade

See the [cross-device evaluation and buying plan](SMART_GLASSES_REPORT.md),
[developer setup guide](SMART_GLASSES_DEVELOPER_GUIDE.md) and
[combined printable report](Adams-Smart-Glasses.pdf). Use the original Blade
for synthetic data only; put private access on a supported, managed host.

**Decision requested:** authorize a bench pilot on one original Blade, not a fleet
rollout. The first demonstration is a hardhat badge scan that displays a worker's
recorded certification dates. It requires no Adams password on the glasses and no
new public API. This is a project plan, not a shipped Android application.

## Design constraints and evidence

| Finding | Design decision |
| --- | --- |
| Vuzix describes a modified Android 5.1.1 (API 22), standard Android camera, sensors and BLE in [Blade technical details](https://support.vuzix.com/docs/technical-details-1). | Verify model, firmware, clock, certificate trust and compatible dependency versions on Brian's actual unit. Do not use Blade 2 specifications or assume current Google services. |
| [Blade development guide](https://support.vuzix.com/docs/vuzix-blade-development-getting-started-guide) and [UX guidance, HUD libraries and device profile](https://support.vuzix.com/docs/blade-downloads) describe a small, see-through display and directional navigation. | Treat the right-eye display as a glanceable HUD, not an immersive WebXR surface. Use Android Studio, Kotlin, native views and compatible HUD resources. Test light/dark modes on site. |
| [Browser guidance](https://support.vuzix.com/docs/how-can-i-open-a-webpage-on-my-blade) recommends the companion trackpad. | A browser is useful for a connectivity check, not for the full Next.js portal, dense tables or Microsoft login. Leave editing and long documents on the phone. |
| [Blade barcode documentation](https://support.vuzix.com/docs/working-with-the-barcode-sdk-3) includes QR; [current SDK](https://github.com/Vuzix/sdk-barcode) and [sample projects](https://github.com/Vuzix/Vuzix_Barcode_SDK_Sample) distinguish intent scanning from deprecated embedded modes. | Start with `ScannerIntent.ACTION` and the single-result sample. Check installed scanner, returned result type and SDK minimum Android version before pinning a dependency. Avoid a continuous camera stream. |
| [Companion settings](https://support.vuzix.com/docs/controlling-blade-app-settings-from-the-companion-app) use Android broadcasts. The [iOS connectivity framework](https://support.vuzix.com/docs/vuzix-connectivity-framework-for-ios) describes small BLE messages, a linked phone and Blade OS 2.10 or later. | Use direct Wi-Fi HTTPS first. Check firmware and phone OS before budgeting for a custom companion. Companion settings and shared BLE transport are distinct features. |

## P0: scan to a worker card (estimated 3-5 engineering days)

1. IT inventories the unit, confirms OS support/patch status with Vuzix and
   checks that the battery, camera and touchpad work. Use an isolated test
   network, a non-production badge and synthetic certification records.
   Follow the [ADB setup guide](https://support.vuzix.com/docs/enable-adb-debugging-on-the-vuzix-blade)
   for development; disable debugging after installation.
2. Android developer starts from the [sample Blade project](https://support.vuzix.com/docs/sample-vuzix-blade-project).
   Test HTTPS against staging with normal certificate validation. Stop if TLS,
   scanner compatibility or the device's security posture is unacceptable.
   Never bypass certificate errors. Evaluate a supported device instead.
3. Wearer taps Scan, centers the badge and receives a single result. Accept
   only the configured Adams HTTPS host and exact `/worker/{id}` path.
   Reject unrelated codes locally. Construct the request from the trusted
   base URL and encoded ID; never navigate to an arbitrary scanned URL.
4. Call `GET /api/public/worker/[id]` once per deliberate scan. The endpoint
   records scan events and rate limits callers (60/minute per client key);
   devices may share a site IP. Show name and employment status first, then
   one certification title and expiration per card. Swipe to advance, tap
   to rescan and Back to clear. Do not retain photos or downloaded records.
5. Show "Date unknown" for missing or invalid dates, not "Current". Show
   explicit invalid/revoked, offline, rate-limited and retry states. Clear
   the old worker on every new scan. A record is not authorization to work.

**Acceptance:** compare 20 scans against the portal including expired, missing,
revoked and unreadable badges. Require zero wrong identities, no stale results
on disconnect, at least 18/20 readable badges within two attempts and a target
median under five seconds from scan to card. Record battery drain over 30
minutes, glare and input errors. Safety and IT must approve progression.

## Subsequent phases (estimates after P0)

| Phase | Owner and estimate | Deliverable and exit test |
| --- | --- | --- |
| P1: read only | Platform + Android, 1-2 weeks | Pair with a signed-in member, show assigned jobsites, tasks and certs via narrowly scoped endpoints. Verify expiry, lost-device revocation and denial for an unrelated member. |
| P2: confirmed actions | Field ops + platform, 1-2 weeks | One checklist item per screen; optional receipt photo with preview, explicit consent, upload confirmation and retry without duplicate creation. Test network loss and cancellation. |
| P3: notifications | IT + mobile, 1 week discovery | Test opt-in task reminders through the Companion app; evaluate Connectivity SDK only if custom delivery is needed. Measure delivery, battery and interruptions. |

Pairing is separate from hardhat identification. A signed-in portal user requests
a short-lived, single-use pairing QR. The wearer scans it and the portal user
confirms the displayed device before the server grants limited, expiring access.
Do not encode credentials or reusable sessions in the QR. Log enrollment and
revocation, and block private workflows if adequate device protection is unavailable.

**Field safety:** run tests stationary in a designated safe area. Do not use
during energized work, driving, climbing or equipment operation. Verify required
PPE and site camera policy independently; these glasses are not presumed to
replace required eye protection. Keep financial details off notifications.

**Open questions for the pilot:** What exact firmware is installed? Which phone
will pair with it? Is site Wi-Fi usable without a captive portal? Who approves
the test area, camera use, and certification wording?
