# Android builds & Google Play release

Application id: **`app.maarugang.mobile`** (permanent: Play never allows changing it). Display name: **Hisaab**. URL scheme: `hisaab://`.

Everything below is automated by `.github/workflows/android-apk.yml`. No Expo account, EAS or local Android SDK is needed.

## 1. Build variants

| Variant | Capture modules | Output | Who it's for |
|---|---|---|---|
| **standard** | None: `modules/notification-capture` and `modules/sms-capture` are excluded from autolinking | `hisaab-<ver>-build<N>-<sha>.apk` (arm64-v8a + x86_64) | Sideloading on any phone |
| **play** | Notification capture **and** bank SMS capture (SMS can be switched off, see below) | `hisaab-<ver>-build<N>-<sha>.aab` (arm64-v8a, armeabi-v7a, x86_64) | Google Play |
| **autocapture** | Same code as *play* | `…-autocapture.apk` | Sideloading on phones that allow it; the CI smoke test |

**Why two variants.** Google Play Protect's enhanced fraud protection (live in India and other markets) **refuses to install sideloaded apps** that declare `BIND_NOTIFICATION_LISTENER_SERVICE`, `RECEIVE_SMS`, `READ_SMS` or `BIND_ACCESSIBILITY_SERVICE`, and there's no "install anyway". Installs from Google Play aren't affected. So the APK people download from GitHub leaves both capture modules out, and the Play build includes them. CI fails the build if the standard APK ever declares one of those permissions.

Switch locally with `node scripts/autocapture-variant.mjs on|off [--no-sms]` (edits `expo.autolinking.exclude` in `package.json`; `off` is the committed default), then run `npx expo prebuild --clean`. The JS side detects missing native modules at runtime: the *Auto-capture payments* and *Bank SMS* screens explain why the feature is absent.

**Play build without SMS.** Set the repository variable `PLAY_INCLUDE_SMS=false` and CI builds the play variant with `--no-sms`: notification capture only, no `READ_SMS`/`RECEIVE_SMS` in the manifest. Use it while Google reviews the SMS declaration (§8a), or if it's refused. What each source captures is described in [09-data-capture.md](09-data-capture.md).

## 2. Versioning

| Field | Where | Rule |
|---|---|---|
| `version` (what users see, e.g. 1.0.0) | `app.json` → `expo.version` | Bump by hand for user-visible releases |
| `versionCode` (what Play compares) | `app.config.js` reads `APP_VERSION_CODE` | CI sets it to **100 + GitHub run number**: always increasing, never reused. Locally it falls back to `app.json` → `android.versionCode` |

Play rejects an upload whose `versionCode` it has seen before. Never upload an AAB built locally with the fallback code to a track CI also uses.

## 3. Signing

- **Upload key.** You create it once and keep it secret. CI signs the AAB and both APKs with it.
- **App signing key.** Google holds it under **Play App Signing**, which is mandatory for new apps. Google re-signs what users download. If the upload key is lost, ask Google Play support to reset it: Console → *Setup → App signing → Request upload key reset*.
- `plugins/withReleaseSigning.js`, an Expo config plugin, adds a `hisaabUpload` signing config to `android/app/build.gradle` and uses it for `release` **only when `HISAAB_UPLOAD_STORE_FILE` is set**. Otherwise release builds keep the template's debug signing, so forks and local builds still work.
- Debug-signed and upload-key-signed APKs can't update each other. Neither can update the version installed from Play, which Google signs with its own key. Switching means uninstalling once, which erases the data on that phone; a JSON backup can't be restored yet.

### Create the upload key (once)

Run this on a trusted computer with a JDK installed; `keytool` comes with Java. Use strong passwords and store them in a password manager.

```bash
keytool -genkeypair -v -storetype JKS -keystore hisaab-upload.jks \
  -alias upload -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Hisaab, O=Maarugang, C=IN"
base64 -w0 hisaab-upload.jks > hisaab-upload.jks.base64   # macOS: base64 -i hisaab-upload.jks
```

Keep `hisaab-upload.jks` backed up outside the repo. **Never commit it.**

## 4. Secrets & variables

GitHub → repository → *Settings → Secrets and variables → Actions*.

| Kind | Name | Value | Needed for |
|---|---|---|---|
| Secret | `ANDROID_UPLOAD_KEYSTORE_BASE64` | contents of `hisaab-upload.jks.base64` | Signing |
| Secret | `ANDROID_UPLOAD_KEYSTORE_PASSWORD` | keystore password | Signing |
| Secret | `ANDROID_UPLOAD_KEY_ALIAS` | `upload` (or your alias) | Signing |
| Secret | `ANDROID_UPLOAD_KEY_PASSWORD` | key password | Signing |
| Secret | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | project URL and public anon/publishable key ([guide](11-supabase-setup.md)) | Sync. Without them, builds have sync off |
| Secret | `GOOGLE_SERVICES_JSON` | the whole `google-services.json` ([guide](12-push-setup.md)) | Instant push. Without it, changes arrive with the background sync |
| Secret | `PLAY_SERVICE_ACCOUNT_JSON` | the full JSON key of a Play service account | Automatic Play upload |
| Variable | `PLAY_TRACK` | `internal` (default), `alpha` (closed testing), `beta` (open testing) or `production` | Which track CI uploads to |
| Variable | `PLAY_RELEASE_STATUS` | `draft` (default), `completed`, `inProgress` or `halted` | `draft` until the app's first release has been rolled out by hand; then `completed` |
| Variable | `PLAY_INCLUDE_SMS` | `true` (default) or `false` | `false` builds the play variant without bank SMS capture (§1, §8a) |

Without the signing secrets, builds are debug-signed and nothing is uploaded to Play. The release notes say which applies.

### Play service account (for automatic uploads)

1. Google Cloud Console → create, or pick, a project → *IAM & Admin → Service accounts* → create one (no roles needed) → *Keys → Add key → JSON*. Download the JSON file.
2. Enable the **Google Play Android Developer API** for that project.
3. Play Console → *Users and permissions* → *Invite new users* → enter the service account's email → app permissions for Hisaab: *Release apps to testing tracks* (and *Release to production* if CI should publish there) → invite.
4. Put the whole JSON file into the `PLAY_SERVICE_ACCOUNT_JSON` secret.

## 5. The CI pipeline, step by step

Three jobs run side by side, each on its own machine: **checks**, **build (standard)** and **build (play)**. When all three have succeeded, **publish** makes the release. If one fails, nothing is published.

**checks:** `npm ci` → `npm run verify`, which runs typecheck, lint and about 480 tests.

**build (standard)** and **build (play)** take the same steps:

1. **Version code:** `APP_VERSION_CODE = 100 + run number`, the same in every job of the run.
2. **Settings:** the sync keys and the Firebase file are checked. A secret key stops the build here.
3. **Upload key:** decoded into the runner's temp directory if the secret exists. Never printed or uploaded.
4. **Build:** the capture modules are left out (*standard*) or put in (*play*) → `expo prebuild --clean` → Gradle. *standard* makes an APK (`assembleRelease`). *play* makes the AAB plus the auto-capture APK in one Gradle run (`assembleRelease bundleRelease`).
5. **Permissions:** `aapt2 dump permissions` writes `permissions-<variant>.txt`. The standard APK's manifest is also checked for blocked permissions (the build fails if one is found).
6. **Emulator smoke test** (Android 14, x86_64, KVM). `scripts/ci-smoke-test.sh` installs the APK on a clean emulator, launches it, waits 30 s, and records whether the process is alive. Evidence per APK, attached to the release:
   - `smoke-<variant>-errors.txt`: `FATAL`, `AndroidRuntime`, `Fatal signal` and `ReactNativeJS` lines. Read this first.
   - `smoke-<variant>-logcat.txt`: the full log.
   - `smoke-<variant>-exit-info.txt`: Android's record of how the process ended.
   - `smoke-<variant>-screen.png`: what was on screen after 30 s.
   - `smoke-<variant>-crash-files.txt`: reports the app's own crash logger wrote (see §7).

**publish:**

1. **Play upload** (push to `main` only). Runs when the Play credentials and the upload key exist and the **auto-capture smoke test passed**. Uploads the AAB with `r0adkll/upload-google-play` to `PLAY_TRACK` with `PLAY_RELEASE_STATUS` and the notes in `distribution/whatsnew/whatsnew-en-US`. A Play API error doesn't stop the next step; it's reported in the release notes.
2. **GitHub release** `apk-<run>`, marked as a pre-release. Includes both APKs, the AAB, the permission lists and the smoke evidence. The title gets "(smoke test FAILED, do not install)" if the standard APK didn't survive launch.

### What is kept between runs

Two caches, both in GitHub's Actions cache, keep a build from repeating work whose inputs haven't changed:

- **Compiler cache** (ccache): the C++ code of React Native's libraries, which is most of a build. It's stored per variant under a key made from `package-lock.json`. After a dependency upgrade, only the changed libraries are compiled again.
- **Gradle's home** (`gradle/actions/setup-gradle`): downloaded libraries, and the build cache (`--build-cache`) with compiled Kotlin/Java and resources.

The JavaScript bundle, the app config with the version code, and the signing are made anew in every run.

- A run on `main` can only use caches written by runs on `main`, and GitHub deletes a cache nobody used for 7 days. Such a run compiles everything once more and takes longer: about 20 minutes instead of 8 (both measured on 30 December 2026; one job after the other without caches took 36). Nothing else changes.
- To build without the caches, raise `ccache-v1` in the workflow to `ccache-v2` and leave out `--build-cache` for that run.
- Keep Gradle's **configuration cache off** in CI. It would store the signing passwords in the Actions cache.

## 6. Code shrinking (R8) is off

Expo's template enables R8 for release builds. It removed the no-argument constructor of `androidx.work.impl.WorkDatabase_Impl`, which WorkManager creates by reflection. WorkManager comes in through `expo-background-task`. The app then crashed in `androidx.startup.InitializationProvider` before any app code ran:

```
Unable to get provider androidx.startup.InitializationProvider:
NoSuchMethodException: androidx.work.impl.WorkDatabase_Impl.<init> []
```

`app.json` → `expo-build-properties` therefore sets `enableMinifyInReleaseBuilds: false` and `enableShrinkResourcesInReleaseBuilds: false`. It also adds keep rules for Room and WorkManager, so shrinking can be re-enabled later.

**Re-enabling safely:**
1. Set both flags to `true`.
2. Push.
3. Check that both smoke tests say `ALIVE` and that `smoke-*-errors.txt` has no `ClassNotFoundException` or `NoSuchMethodException`.
4. Exercise the background task, notifications, receipts and sync on a device before releasing.

Play's size limits are far above Hisaab's size.

## 7. Crash diagnostics on devices

- **Crash logger:** `modules/crash-log`, a local Expo module, starts from a `ContentProvider` with `initOrder` 1000, before `Application.onCreate`. It installs an uncaught-exception handler that writes the stack, the app log and this process's logcat to `files/logs/` **and** to the public **Downloads/Hisaab/** folder. Writing to Downloads uses MediaStore and needs no permission.
- **Next start:** it records how the previous process ended (Android 11+ `ApplicationExitInfo`: native crash, ANR, initialization failure) as `hisaab-exit-….txt`.
- **JS logs:** console output, `[boot]` checkpoints, uncaught JS errors and unhandled rejections go to the same log, through `src/lib/logger.ts`. It's installed from `index.js` before expo-router loads.
- **Users:** a rendering error shows a recovery screen with **Share logs** instead of closing. *Settings → Diagnostics → Share logs / Save logs to Downloads* works at any time.

## 8. First Play release (manual, once)

The Play API can't create the first release of a new app. That has to happen in the Console:

1. Play Console → *Create app*: name "Hisaab", default language English (en-US), App, Free. Accept the declarations.
2. *Setup → App integrity → App signing*: keep **Play App Signing** on, which is the default when you upload an AAB.
3. *Testing → Internal testing → Create new release* → upload the `.aab` from the newest GitHub release (`apk-<run>`), signed with your upload key, i.e. built after the signing secrets were added → release notes → *Save* → *Review release* → *Start rollout to Internal testing*.
4. *Internal testing → Testers*: create an email list with your Google account → copy the **opt-in link** → open it on the phone → *Become a tester* → install from the Play Store.
5. Complete *Policy → App content*:
   - Privacy policy: `https://nanda-1243.github.io/hisaab/privacy-policy.html` (see *Public pages* below)
   - App access: all features usable without an account.
   - Ads: no.
   - Content rating questionnaire: a finance utility. Answer **Yes** to users interacting or exchanging content (group chat between invited members); everything else No.
   - Target audience: 18+.
   - Data safety: answers in `docs/play/data-safety.md`.
   - Government app: no.
   - Financial features: personal finance tracking; not a lender or bank.
6. *Grow → Store presence → Main store listing*: text in `docs/play/listing.md`, screenshots in `docs/play/screenshots/`.

From then on, every push to `main` uploads a new internal build automatically once `PLAY_SERVICE_ACCOUNT_JSON` is set. Set `PLAY_RELEASE_STATUS=completed` after step 3, so builds roll out instead of sitting as drafts.

### Public pages

Google Play and the app open four pages: the privacy policy, the account deletion page, the user guide and the chat rules. They are written here, in `docs/`, and published from the public repository [nanda-1243/hisaab](https://github.com/nanda-1243/hisaab) (GitHub Pages, branch `main`, root folder), so this repository can be private.

After a change to `privacy-policy.md`, `delete-account.md`, `user-guide.md`, `chat-rules.md` or `docs/guide/`:

1. `python3 scripts/build-public-pages.py . HEAD ../hisaab`, with a copy of the public repository in `../hisaab`.
2. Commit and push there. The pages follow within a few minutes.

The app's links are in `src/lib/webPages.ts`. The addresses in Play Console: privacy policy under *App content → Privacy policy*, account deletion under *App content → Data safety*, website under *Store settings → Store listing contact details*.

## 8a. SMS permission declaration (before SMS reaches users)

`READ_SMS` and `RECEIVE_SMS` are **restricted permissions** on Google Play. An app bundle that declares them is only accepted after the *Permissions declaration form* is approved. Until then, Play may block the release or reject the upload, even on internal testing.

**Fill in the form:** Play Console → *Policy → App content → Sensitive permissions (SMS and Call Log permissions) → Start*.

| Question | Answer |
|---|---|
| Core functionality | **SMS-based money management**: "Apps that track and manage budgets or finances using SMS (e.g. bank transaction alerts)" |
| Permissions used | `READ_SMS` (reads bank messages already on the phone, only when the user taps *Find older payments*, for the period they choose: 90 days, 6 months or at most 1 year) and `RECEIVE_SMS` (new bank messages as they arrive) |
| Why the app needs them | "Hisaab is a personal expense tracker. With the user's permission it reads bank and UPI transaction SMS (debits and credits) on the device to create expense and income drafts, which the user reviews and confirms in the Bills inbox. Only messages from bank/payment sender IDs that mention an amount and a debit or credit are read; OTPs and personal messages are ignored and never stored. Message content is processed on-device only and is never uploaded. A draft keeps what was read (amount, date, payee, reference), not the text of the message." |
| Is it the core feature? | Yes: expense tracking from bank messages is promoted in the store listing (`docs/play/listing.md`) |
| Alternatives considered | Notification access (also implemented) misses SMS on phones whose messaging app isn't supported and can't read past messages; manual paste is still available |

**Demo video** (YouTube unlisted or Google Drive link, 30–90 s, record on a phone):
1. Settings → *Bank SMS*: show the disclosure text.
2. Tap *Allow SMS access*: show Android's permission prompt and allow.
3. Pick *90 days* and tap *Find older payments*: show the result line.
4. Open the Bills inbox: show the drafts, add one as an expense, and link one to an expense that's already there.
5. Receive a new bank SMS (or a test SMS from the emulator: `adb emu sms send AX-HDFCBK "Rs.250.00 debited ..."`) and show it appear.

**Keep in step.** The longest period (1 year) is named in five places: this table, `docs/privacy-policy.md` §2a, `docs/play/permissions.md`, `docs/play/listing.md`, and the app itself (`LOOK_BACK` in `src/features/smscapture/ingest.ts` and the disclosure in `src/app/sms-capture.tsx`). Changing it means changing all of them, and sending Google an updated declaration if one is already in.

**In-app requirements (already met):** the permission is requested only after the user opens *Bank SMS* and taps *Allow*, behind the disclosure (`src/app/sms-capture.tsx`); the *Older bank messages* card in Bills only leads to that screen until SMS access is on; the app works without it; nothing is uploaded; turning it off is explained on the screen.

**Ship order that avoids blocking:**
1. Set `PLAY_INCLUDE_SMS=false`, release notification capture first, and submit the declaration with the video.
2. When it's approved, delete the variable (or set it to `true`). The next CI build includes SMS capture.

If the declaration is refused, keep `PLAY_INCLUDE_SMS=false`. Notification capture, paste and share still work.

## 9. Production rollout

Internal testing (up to 100 testers, available in minutes) → **Closed testing**. New personal developer accounts must run a closed test with at least 12 testers for 14 days before production access is granted. Then → **Production**, preferably as a staged rollout (e.g. 20%). Promote a tested build in the Console (*Promote release*) rather than uploading a new one, or set `PLAY_TRACK` and push.

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Play: "Version code N has already been used" | The AAB was built with a code Play has seen (e.g. a local build). Re-run CI, which gives a new run number, or raise `app.json` → `android.versionCode`. |
| Play: "Your APK or Android App Bundle is signed with the wrong key" | The AAB isn't signed with the registered upload key: either the secrets are missing (debug-signed) or a different keystore was used. Check the release notes' signing line. |
| CI Play step "skipped" | Not a push to `main`, secrets missing, or the auto-capture smoke test didn't pass. The release notes say which. |
| CI Play step fails on a new app | The first release must be uploaded manually (§8), or the service account lacks permission for this app. |
| "App blocked to protect your device" when sideloading | Play Protect blocks the auto-capture APK (notification listener / SMS). Install the standard APK, or install from Play. |
| Play rejects the bundle: "uses SMS permissions" / restricted permissions | The SMS declaration isn't approved yet (§8a). Set `PLAY_INCLUDE_SMS=false` and re-run. |
| App closes at launch | Read `smoke-standard-errors.txt` from the release. On a phone, look in Downloads/Hisaab for `hisaab-crash-…` / `hisaab-exit-…`. |
| Update fails to install over an older build | The signing keys differ (debug vs upload key). Uninstall the old build; local data is lost unless sync was on. A JSON backup can be exported but **not restored** yet, so don't uninstall a copy with data you need; CSV import brings back expenses, deposits and discounts only. |
