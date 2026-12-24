<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Verification commands

- Types and lint: `npx tsc --noEmit -p .` and `npx eslint <paths>` (`npm run lint` is `next lint`).
- Wearables unit tests: `npx -y tsx --test lib/wearables/wearables.test.ts`.
- Bridge and fixture tests: `node --test prototypes/devin-hud/bridge.test.js`.
- `.env.local` points at the production Azure Postgres. Do not exercise write routes against `next dev` without asking.

## Blade app builds (`prototypes/adams-blade`)

- The repo is under OneDrive, which locks `app/build`. Copy `app/src` and `app/build.gradle` to a folder outside OneDrive and build there with `gradlew.bat assembleDebug assembleProd --no-daemon`.
- `JAVA_HOME=C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot`, `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk`.
- minSdk is 22: no `java.util.function`, `java.time` or other API 24+ classes.
- `adb reverse tcp:4186 tcp:4186` is lost on every reconnect. Android paths in Git Bash need doubled slashes (`//sdcard//x.png`).
