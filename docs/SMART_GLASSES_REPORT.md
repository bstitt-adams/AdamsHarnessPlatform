# Smart glasses for Adams Electric

## Purchase decision

**Start with the Blade Adams already owns. Buy one Even G2 for camera-free work and one Ray-Ban Meta Gen 2 for camera and voice testing, if both workflows pass review.** At US reference prices that is $978 before accessories. For industrial work, request an LX1 evaluation unit before committing to consumer hardware or a fleet.

Adams Electric | Engineering and field operations | 23 December 2026

### Decide by job, not by brand

| If Adams needs... | First choice | Why this purchase earns a trial |
|---|---|---|
| A quick demonstration using existing APIs | Original Blade, $0 incremental | Read a test hardhat badge, then show recorded training dates. No new hardware or private sign-in required. |
| Captions and short prompts without a camera | [Even G2, $599](https://www.evenrealities.com/products/g2-a) | A physical no-camera design and a web developer toolkit. Still requires site approval for microphones and phone use. |
| First-person capture and spoken answers | [Ray-Ban Meta Gen 2, from $379](https://www.ray-ban.com/usa/ray-ban-meta-ai-glasses-gen-2) | Tests whether audio alone can replace a screen. Buy only for approved recording environments. |
| Camera and readable instructions in one frame | [Meta Ray-Ban Display, $799](https://www.ray-ban.com/usa/meta-ray-ban-display) | Substitute for Gen 2 if every trial needs visible text. Test the wristband with work clothing and site policy. |
| A managed Android field workflow | [Vuzix LX1, $2,199.99](https://www.vuzix.com/products/vuzix-lx1-smart-glasses) | More direct reuse of the Blade app. Demonstrate mount, fit, patch support and deployment before purchase. |
| Hands-on 3D coordination | Borrow XREAL One Pro + Eye + Beam Pro | Test actual tracking with an inert training model. Do not buy for basic checklists. |

### What this report establishes

This is a documentation and source-code review, not a hardware benchmark. Prices are reference listings, not stock confirmations or quotes. US availability, release channels and language features may vary. The platform review uses `e38621e`. The companion [developer guide](SMART_GLASSES_DEVELOPER_GUIDE.md) covers build and test requirements; the [bench plan](VUZIX_BLADE_PLAN.md) supplies the initial scan protocol.

## What the original Blade can prove

The original Blade is a small Android computer with a see-through screen. It is a good way to learn **which information a worker needs next**. It is not a reliable substitute for testing a modern model's optics, speech engine, battery, enterprise controls or room tracking.

| Documented capability | Implication for Adams |
|---|---|
| [Modified Android 5.1.1](https://support.vuzix.com/docs/technical-details-1), API 22; [1 GB RAM and 8 GB flash](https://support.vuzix.com/docs/overview-29) | Use native views, small HTTPS responses and a short in-memory workflow. Test certificate trust. Do not load the full Next.js portal or run a local language model. |
| [480 x 480, 19 degrees, right eye](https://support.vuzix.com/docs/how-large-is-the-vuzix-blade-display), full color | Design for one title, one value, one action. Do not shrink a spreadsheet. Test eye dominance, corrective lenses and glare. |
| [Camera up to 8 MP, 720p, dual microphones](https://support.vuzix.com/docs/overview-29) | Autofocus and stereo speakers are marked **Blade Upgraded only**. Test the actual scan distance. Use captions or an approved [Bluetooth audio device](https://support.vuzix.com/docs/why-is-there-no-sound-coming-out-of-my-bluetooth-headphones) for sound. |
| [Touchpad and directional key events](https://support.vuzix.com/docs/interaction-methods-3), motion and proximity sensors | Tap selects; swipe changes cards; two-finger tap goes back. Head orientation is not position. Do not use head movement alone to submit data. |
| [2.4 GHz Wi-Fi](https://support.vuzix.com/docs/what-wi-fi-bands-does-blade-support), BLE, [phone-provided GPS](https://support.vuzix.com/docs/how-can-i-add-gps-service-to-my-application) | Check the site network before visiting. Prefer manual site selection to unreliable indoor GPS. Use small companion messages, not continuous video over BLE. |
| [No Google Play or GMS](https://support.vuzix.com/docs/does-blade-support-the-google-play-store); [browser navigation needs help](https://support.vuzix.com/docs/how-can-i-open-a-webpage-on-my-blade) | Test a signed APK over USB. Avoid dependencies on Play Services, modern WebView behavior, push delivery or sign-in popups. |

**Hard boundary:** keep the Blade in a controlled test environment with synthetic records. Do not install an employee's production session. If the OS cannot establish normal trusted HTTPS, use a local fixture or move the experiment to the phone. Never weaken transport checks.

## Four experiments using one Blade

Run the same tasks on a phone first. Measure time, errors, interruptions and what the worker had to remember. Then change only the output or capture device. That separates the value of the workflow from enthusiasm for new hardware.

### 1. Camera-free and lightweight HUD

Build a version without camera permission, scanner invocation or recording actions. A phone operator selects a synthetic jobsite and sends `North shop / Bay 4 / 3 deliveries`. Swipe for the next delivery, tap to see a short note, double-finger tap to exit. Repeat in monochrome with a narrow text area. Compare with a G2 and a phone lock-screen notification.

**Limit:** the Blade still physically contains a camera. Run this simulation in an approved lab, never as an exemption at a no-camera site. Test the G2 separately for weight, legibility and microphone restrictions.

### 2. Spatial computing and developer work

Place a printed training QR on an inert mock panel. On scan, display panel ID, drawing revision and a cue to open a model on the workstation. Rotate the Blade to test whether switching pages by deliberate input beats orientation-based navigation. A label on the HUD stays in the wearer's view; it does not stay on the panel.

**Transfer:** carry the element ID, revision and selected step into Unity. On a tracked device, test whether the virtual label stays on the model after walking around it and after tracking loss. Blade cannot establish this. No layout, clearance or energized-work decisions.

### 3. Everyday camera and voice AI

Read a test badge or asset tag; ask a constrained question such as "Show the warranty date." Show a short answer and its source. Repeat with screens disabled and speech through a phone. Require read-back of identifiers and explicit review on the phone before saving any observation.

### 4. Language, captions and learning

Start with recorded, consented English and Spanish phrases. Display an approved translation, then compare it with a live machine translation. Add same-language captions for noisy meetings and a glossary drill for apprentices. Measure meaning and correction time, not just transcription speed. Keep the original available at one tap.

## Cross-device decision matrix

This table summarizes the model-specific evidence on the following pages. The HUD column asks whether the **hardware** fits a camera-free requirement. "Host" indicates a proposed phone or computer workflow, not a built-in feature. "No" in spatial means do not plan on world-locked content with this configuration.

| Model | Camera-free HUD | Spatial development | Capture / voice | Language route |
|---|---|---|---|---|
| Original Blade | Simulate only | Orientation only | QR, commands | Host captions |
| Even G2 | Yes | No | Mic, no camera | On-lens text |
| Vuzix Z100 | Yes | No | Host only | Host text |
| LX1 / M400 | No | 2D field apps | Industrial capture | Custom app |
| Ray-Ban Meta Gen 2 | No display | No | Camera, audio | Audio + phone |
| Oakley Meta HSTN / Vanguard | No display | No | Camera, audio | Audio + phone |
| Meta Ray-Ban Display | No | Lens cards | Camera, audio | Lens + audio |
| Rokid Glasses | No | HUD apps | Camera, voice | Lens translation |
| RayNeo X3 Pro | No | 6DoF claim; verify | Camera, voice | Lens translation |
| VIVE Eagle | No display | No | Camera, audio | Speech + image |
| XREAL One Pro + Eye | No | 6DoF with host | Eye + host | Host subtitles |
| VITURE Pro XR / Luma | Camera-free monitor | Rotation | Host | Host subtitles |
| VITURE Luma Ultra | No | 6DoF SDK | Cameras + host | Host subtitles |
| VIVE XR Elite | No | OpenXR training | Passthrough; not a bodycam | Custom subtitles |

**One purchase cannot validate all four categories.** A no-camera trial rules out hands-free optical scanning on that device. An audio-only trial cannot validate readable overlays. A bright screen does not track position. Buy a second model only when the first cannot answer the next project question.

## Comparison: displays and industrial work

**Read the comparisons as use-case fit.** A product feature is not a promise that an outside app can invoke it. "Host" means a connected phone or computer provides that function. Camera-free describes hardware, not whether recording is turned off.

| Device | Display and sensing | Advantages for Adams | Disadvantages and decision |
|---|---|---|---|
| [Blade original](https://support.vuzix.com/docs/overview-29) | Right-eye color HUD, camera, mic, orientation | Existing device; local APK; QR and offline commands. | Old OS, small screen, no native room tracking. Lab only. |
| [Even Realities G2](https://www.evenrealities.com/smart-glasses/) | Camera-free, binocular green text, four mics; [576 x 288 canvas](https://hub.evenrealities.com/docs/build/display) | Quiet prompts, meeting captions, translation; TypeScript-friendly. | No point-of-view scan. Phone dependency; microphone policy still applies. **Buy one for captions.** |
| [Vuzix Z100](https://support.vuzix.com/docs/overview-28) | Camera-free secondary display, BLE and frame tap | Direct control of text/images from a phone; simple multi-platform companion. | No independent capture; source voice and translation on host. Verify supply and support before designing around it. |
| [Vuzix LX1](https://www.vuzix.com/products/vuzix-lx1-smart-glasses) | Android 15, monocular industrial HUD, voice, removable 7,000 mAh battery, IP54 | Closest modern Android path for hands-free picking and guided inspections. | Headband or cap is not proof of approved hardhat fit. Not see-through spatial AR. **Request loaner.** |
| [Vuzix M400](https://www.vuzix.com/products/m400-smart-glasses) | Camera, small display, hot-swap power, IP67 | Weather-exposed service work, mounting options. Listed at $1,499.99. | Vendor says Android 13 with no planned routine OS security updates. Do not standardize without an IT-supported lifecycle. |

### Selection rule

For a restricted facility, first ask about **camera hardware, microphones, radios, personal phones and cloud processing**, separately. If a site prohibits all five, use its approved non-recording procedure instead. If the job is warehouse picking, prioritize a supported Android device over fashionable frames. For a meeting where the user only needs captions, avoid the camera entirely.

## Comparison: camera, voice and AI

| Device | Strengths | Tradeoffs and recommendation |
|---|---|---|
| [Ray-Ban Meta Gen 2](https://www.ray-ban.com/usa/ray-ban-meta-ai-glasses-gen-2) | First-person capture, open-ear audio, voice and phone app integration. Natural for narrated observations. | **No in-lens screen.** Show confirmations on the phone. Open audio can expose information and be hard to hear. Best low-cost camera trial. |
| [Meta Ray-Ban Display](https://www.ray-ban.com/usa/meta-ray-ban-display) | 600 x 600 color display in one lens, 12 MP camera, six mics, Neural Band, caption and translation features. | Not a 6DoF design tool. Wrist accessory, fit and app distribution add constraints. Buy instead of Gen 2 when reading is essential. |
| [Oakley Meta HSTN / Vanguard](https://developers.meta.com/wearables/faq/) | Same toolkit family; alternative form factors for an audio-and-camera trial. | No visual checklist. Fit, manufacturer markings and PPE review are model-specific. Do not buy merely to duplicate Gen 2 API coverage. |
| [Rokid Glasses with display](https://global.rokid.com/products/rokid-glasses) | 49 g, binocular Micro LED, 12 MP camera. [Rokid Open Platform](https://open.rokid.com/?lang=en) describes phone-mediated and on-device paths. | Verify regional SDK permissions, licensing, installation and managed distribution. **$699 alternative** to Meta Display if local Android control is more important. Do not substitute the non-display Style. |
| [RayNeo X3 Pro](https://www.rayneo.com/products/x3-pro-ai-display-glasses) | Standalone Android-based system, full-color display, camera, AI, captions and advertised Creator Mode spatial capabilities. | At $1,299, require an actual SDK demo on the exact firmware. Runtime, camera access and thermals need testing. Best combined R&D alternative; not the cheaper Air display family. |
| [HTC VIVE Eagle](https://www.vive.com/eu/product/vive-eagle/overview/) | 12 MP capture, voice and image translation; strong consumer comparison for multilingual work. | Audio-first, not the XR Elite. US availability, subscriptions and an Adams-capable public SDK were not established. Evaluate native translation only until confirmed. |

**Meta distinction:** [Device Access Toolkit](https://developers.meta.com/wearables/device-access-toolkit/) describes camera, speech, input and compatible displays. This does not establish access to Meta AI's private conversations, built-in translator output or every gesture. Test only the documented interfaces on a registered app.

## Comparison: spatial and workstation use

**3DoF** tracks rotation. **6DoF** adds translation through space. Neither implies survey accuracy. A screen mirrored from a laptop is useful without either, but it is not registered to a physical object.

| Configuration | Advantages | Constraints and decision |
|---|---|---|
| [XREAL One / One Pro + XREAL Eye](https://developer.xreal.com/download/) | Large workstation view, Unity SDK path to 6DoF with Eye. Use Beam Pro for a reproducible lab host. | Base and accessory configurations differ. SDK 3.1.0 explicitly requires Eye and updated firmware for this 6DoF route. Cable and camera restrictions. **Borrow first for BIM.** |
| [VITURE Pro XR or Luma](https://www.viture.com/developer/glasses-sdk/glasses) | Camera-free in the published hardware table; external desktop, 3DoF and native SDK. Good for reviewing drawings or writing code in a trailer. | Host, cable, video output and visual occlusion. Not a lightweight notification HUD. No headset QR or positional mapping. Try simple mirroring before code. |
| [VITURE Luma Ultra](https://www.viture.com/developer/glasses-sdk/glasses) | SDK lists 3/6DoF, pass-through camera and stereo tracking. Useful for native desktop applications and research. | Different from **Luma Pro**, listed as 3DoF with camera. Higher native integration and calibration effort. Test tracking on the intended host. |
| [HTC VIVE XR Elite](https://www.vive.com/us/product/vive-xr-elite/overview/) | Immersive training, tracked controllers, Unity/OpenXR and passthrough. Best for a controlled virtual walk-through. | Headset, not everyday eyewear. Require a cleared training area and a spotter. Passthrough does not guarantee raw video access. Confirm SKU support and business licensing. |
| [RayNeo X3 Pro Creator Mode](https://www.rayneo.com/pages/x3-pro-launch) | Vendor advertises Android/Unity ARDK and 6DoF SLAM in a glasses form factor. | Demand a working sample that reacquires the mock panel after tracking loss. A demo video is not proof of repeatable alignment. |

### Recommended BIM demonstration

Have VDC export a small, sanitized model, plus a mapping of `site + drawing revision + element ID` to the model. Use the same ID on Blade and in Unity. Show the selected object and revision, not a full project model. Obsolete revisions or lost tracking must hide the overlay. If viewing the PDF on a normal display is faster and less error-prone, do not fund spatial tracking for that task.

## Language and accessibility

Treat language as four different products: **commands**, **same-language captions**, **translation** and **learning**. Recognition of "Next" does not transcribe a toolbox talk. A long list of consumer languages does not establish offline use or an API license.

| Platform | Documented or proposed language path |
|---|---|
| Blade / industrial Android | [Blade commands run offline](https://support.vuzix.com/docs/does-speech-recognition-require-an-internet-connection-1). Build approved bilingual cards; use phone speech processing for open dictation. [Another audio recorder suspends recognition](https://support.vuzix.com/docs/can-i-use-other-apps-that-record-audio-like-the-camera-while-using-speech-recognition-1). |
| Meta | [Live Translation](https://www.meta.com/help/ai-glasses/955732293123641/) documents downloaded English, Spanish, French, German, Italian and Portuguese packs on supported models. Test offline both ways. Display adds visible output; standard Gen 2 uses audio and phone. |
| Even / Z100 | [G2](https://www.evenrealities.com/smart-glasses/) advertises 35 languages. Test readability and delay. For Z100, generate text on the phone. Neither replaces a camera for reading signs. |
| Rokid / RayNeo | [Rokid](https://global.rokid.com/products/rokid-glasses) advertises up to 89 languages. [X3 Pro](https://www.rayneo.com/pages/x3-pro-launch) lists 14 including English and Spanish. Verify dialect, direction, quota, data destination and offline mode. |
| VIVE / XREAL / VITURE | [Eagle EU](https://www.vive.com/eu/product/vive-eagle/overview/) lists 90+ speech and 70+ visual languages subject to plan/region. For XR Elite and host-driven displays, add Adams subtitles or an approved host service. |

### Adams English / Spanish trial

1. Ask bilingual leads to approve 40 phrases: 10 logistics, 10 materials, 10 numbers/units and 10 negations. Preserve identifiers such as `MCC-2`, `3/4 in` and `480 V`. Example: "Delivery at Gate 3" / "Entrega en la puerta 3."
2. Test both directions, two speakers per language, quiet and recorded background noise. Compare an approved offline phrase card, the vendor translator and [Azure Speech](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support) on an approved host. Use push-to-talk, explicit locale and visible recording state.
3. Target median final caption under 2 seconds after the phrase, at least 95% meaning accepted by bilingual reviewers and **zero unflagged critical identifier, unit or negation errors**. Withhold uncertain results. No translation is a work permit, emergency channel or substitute for a qualified interpreter.

## Adams integration map

The following are existing routes or data sources in the reviewed repository. **The wearable interfaces are proposals**, not deployed features. Prefer shared server functions to duplicating authorization or giving a headset direct database access.

| Field action | Existing Adams capability | Proposed wearable behavior |
|---|---|---|
| Scan training badge | `GET /api/public/worker/[id]` uses a hardhat code, records scan events and returns worker and certification data. | Show only test name, status, training title and date. No artifact or HR detail. Never equate a date with permission. The separate `/api/safety/worker/[id]` has additional role checks. |
| Morning briefing | `GET /api/locations` and `tractionTodos` in the My Tasks policy | Resolve the member's assigned work on the server. Show one next task, due date and selected site. A locations list alone does not prove site assignment. |
| Equipment identification | `userAssets`, My Assets, Jamf and NinjaOne links | Use a verified asset tag or scoped provider ID, then confirm serial and assignment. Do not join Jamf and NinjaOne solely by equal numeric remote IDs or infer ownership from last login. |
| Find an SOP | `POST /api/adams-harness/brains/[id]/query` | Use an authorized named brain and a short question. Render a cited excerpt and revision. If `insufficientEvidence` or citation missing, show "Ask supervisor." No automatic work instructions. |
| Report a hazard | `POST /api/safety/requests` | Draft type, title, description and site; preview optional photo on phone. Honor anonymity, including photo metadata. Submit only after review. Do not delay emergency reporting. |
| Vehicle check | `GET/POST /api/vehicle-inspections` | Present one item at a time while parked. Use canonical item IDs and `pass`, `fail`, `na`. No prefilled passes. Validate completeness on server, preserve defect notes and show returned outcome. |
| Deliver a document | `/api/documents`, `/api/documents/[id]`, `/api/reports/chat` | Show a non-sensitive title and "Open on phone." Recheck permission there. Never display a public bearer URL, spoken financial totals or a full PDF. Report creation stays supervisor/admin only. |

**Source trail:** `lib/hardhat-qr.ts`, `lib/telegram-platform-policy.ts`, `lib/safety/vehicle-checklist.ts`, `lib/documents/server.ts`, `lib/reports/context.ts` and the corresponding `app/api/.../route.ts` handlers. Recheck contracts before development.

## One workflow, several clients

**Keep identity, authorization and facts in Adams.** Share a versioned data contract, a small interaction vocabulary and test fixtures. Expect different packages for Android, phone-connected glasses, Even Hub and Unity. Neither a single APK nor a single website can drive all these devices.

```text
Adams website: device enrollment, approvals, documents, audit
    |
Authenticated Adams server: scoped cards, drafts, source checks
    |-- Managed phone -> Meta / Even / Z100 / Rokid
    |-- Native Android -> LX1 / approved standalone glasses
    |-- Unity or desktop -> XREAL / VITURE / VIVE
    `-- Separate test fixtures -> original Blade / simulator
```

### Proposed contracts, not existing endpoints

| Operation | Server responsibility | Client failure behavior |
|---|---|---|
| `GET /api/wearables/v1/briefing` | Resolve actor and job scope; return small cards with source, revision, expiry, locale and allowed actions. | Clear expired data. Missing scope means no result, not every jobsite. |
| `POST /api/wearables/v1/lookup` | Accept a typed code, not an arbitrary URL. Resolve an authorized asset, document or training record. | Ambiguous match: ask for secondary verification. Never choose the first record automatically. |
| `POST /api/wearables/v1/drafts` | Store a proposed observation with actor, site and request ID. Validate media ownership. | Show "Not submitted" until server acknowledgment. Only retry with the same request ID. |
| `POST /api/wearables/v1/drafts/{id}/confirm` | Recheck actor, permission and version; pass through the approved workflow exactly once. | Lost receipt: look up existing status. Conflict: review again on phone. |

### Access and data handling

Use the existing portal sign-in on a managed device. A link code is short-lived, single-use and confirmed on the signed-in screen; a worker badge is **not** an authentication credential. Offer numeric pairing for camera-free models. Bind users to revocable devices, expire idle sessions and erase transient cards on handoff. Never put service keys in a device app.

Default to no media retention. Keep third-party assistants away from restricted data until IT approves data processing, residency, deletion and consent terms. Log event ID, actor, purpose, source revision, outcome and latency, not raw audio, photos, badge URLs or report content.

## Pilot schedule and acceptance

**Planning estimate: six weeks with one mobile engineer, one platform engineer part-time, a field lead, IT, Safety and bilingual reviewers.** Procurement or vendor onboarding may extend this. Use a phone-only baseline and staged data. A successful bench test authorizes a proposed controlled pilot, not unrestricted deployment.

| When | Owner and deliverable | Exit decision |
|---|---|---|
| Week 1 | IT + mobile: identify Blade, check battery and network, run local card and test scanner. Safety selects stationary test area. | Reproducible installation, clear text and trustworthy connection or fixture-only fallback. |
| Week 2 | Platform + field lead: hardhat scan benchmark, phone baseline, error and expired-date cases. | At least 18 of 20 readable test badges within two attempts; median under 5 seconds. Zero wrong identities or stale records. |
| Week 3 | Mobile + bilingual reviewers: camera-disabled display, voice-only version and language benchmark. | Confirm no unintended recording. Meet language criteria or restrict to approved phrase cards. |
| Week 4 | Platform + IT: prototype scoped briefing, phone pairing and revocation on a supported device. | Test two members, one supervisor, one lost device. No cross-user data. Expired and revoked access denied. |
| Week 5 | Field lead + VDC: trial one observation draft and one tracked training object with loaner if available. | No duplicate submissions after disconnect. Wrong revision or lost tracking suppresses the overlay. |
| Week 6 | Safety + operations: compare with phone across at least five users. Review cost, comfort and policy. | Target 20% lower median task time, no increase in errors, and four of five users preferring the workflow. Otherwise retain phone version. |

### Stop conditions

Stop for discomfort, visual obstruction, overheating, damaged battery, unexpected recording, missing consent or a wrong-person match. Do not use while driving, climbing, operating equipment or doing energized work. Keep drills stationary, away from hazards. Confirm PPE, side protection, hardhat attachment compatibility, hearing protection and client policy with Safety. IP ratings do not certify eye protection. See [OSHA 1926.102](https://www.osha.gov/laws-regs/regulations/standardnumber/1926/1926.102/).

## Budget and procurement checklist

### Choose one starting package

| Package | US reference cost | What Adams learns |
|---|---:|---|
| Existing Blade + existing phone | $0 new eyewear | Whether badge and short-card workflows beat the phone. |
| G2 + Meta Gen 2 | $978 | Two deliberately different paths: no camera versus no screen. Recommended breadth-first pilot. |
| G2 + Rokid Glasses with display | $1,298 | Camera-free versus full capture with a display; conditional on SDK and redistribution approval. |
| G2 + Meta Ray-Ban Display | $1,398 | Visible prompts and translations on both devices, with and without a camera. |
| Industrial-first: LX1 only | $2,199.99 | Android deployment, mounted display and repeat shift workflow. Request a demo before ordering. |
| Optional spatial lab: RayNeo X3 Pro | $1,299 | Standalone ARDK exploration only after the required sample works. |

Use the linked model pages for the underlying prices. These alternatives are not cumulative. Obtain written quotes for XREAL plus Eye and host, VITURE, HTC and any enterprise licenses. Add taxes, fit and prescription lenses, approved mounts, managed phones, charging, replacements, translation minutes, support, security review and engineering time. Do not budget on promotional discounts.

### Ask every finalist for evidence

1. **Access:** can Adams install a private application on this exact US SKU without publishing to consumers? Ask for a working SDK example, permissions, contract terms and any fees.
2. **Control:** can IT enroll, revoke, erase, patch and reassign a device? Obtain the support end date, security response terms and behavior during a phone or account change.
3. **Data:** where does speech, image or diagnostic data go? Can consumer AI, cloud synchronization and automatic recording be disabled? Obtain retention and subprocessor terms.
4. **Use:** test actual helmets, prescriptions, gloves, hearing protection, noise and glare. Confirm return rights after opening. No camera hardware means no camera, not just an app toggle.
5. **Economics:** compare total ownership cost against `minutes saved per task x tasks per shift x shifts x labor cost per minute`. Subtract charging, correction and support time. A second saved is not a benefit if the wearer misses a hazard.

**Decision after the trial:** buy for a demonstrated role, not every employee. Keep the website and phone workflow usable even when no glasses are available.
