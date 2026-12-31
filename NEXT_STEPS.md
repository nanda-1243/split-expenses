# NEXT STEPS: publish Hisaab on Google Play (temporary handoff)

> **Temporary file.** It exists so whoever picks this up (a person, or Claude on another
> account) can finish the Play Store launch **without reading the whole repo**. When every box
> below is ticked, delete it: `git rm NEXT_STEPS.md && git commit -m "Remove launch handoff" && git push`.
> Durable documentation lives in `docs/` (links below) and stays.

## 0. What this project is (60-second version)

- **Hisaab**: free, offline-first expense tracker and bill splitter (Expo / React Native, TypeScript,
  SQLite on the phone, optional Supabase sync). Repo: `nanda-1243/split-expenses`, branch `main`.
- **Play application id:** `app.maarugang.mobile` (permanent). Display name *Hisaab*.
- **Every push to `main`** runs `.github/workflows/android-apk.yml`. It runs the tests, builds the
  APKs and the AAB, **launches both APKs on an Android 14 emulator**, publishes a GitHub Release
  `apk-<N>`, and (once configured) uploads the AAB to Google Play.
- The **Play build** captures transactions automatically from **payment-app notifications** and
  **bank SMS**, and accepts **Share to Hisaab** (order emails, receipts). The **sideload APK** on
  GitHub leaves out notification and SMS access, because Play Protect blocks sideloaded apps that
  request them.
- Docs to read only when needed:
  - [docs/08-android-release.md](docs/08-android-release.md): variants, signing, secrets, CI, Play steps, troubleshooting.
  - [docs/09-data-capture.md](docs/09-data-capture.md): every way transactions get in, and how duplicates are avoided.
  - [docs/privacy-policy.md](docs/privacy-policy.md): what the Play privacy policy page says.
  - [docs/play/](docs/play): listing text, Data safety answers, permissions, screenshots, icon, feature graphic.

**What Claude can't do from a cloud session:** set GitHub secrets, use Play Console, or create Google Cloud service accounts. Those steps need a person (or Claude with
browser/computer access to *your* accounts). Everything in the repo is ready for them.

## 0a. Where things stand (27 December 2026)

| | State |
|---|---|
| App code | Ready for a first internal-testing release. M1–M7 are done and on `main` |
| Newest checked build | **`apk-20`** (versionCode 120), signed with the Play upload key; both APKs launched and stayed open on the emulator. **Always use the newest release whose title doesn't say FAILED** |
| Signing | **Done**: builds from `apk-20` on are signed with the Play upload key |
| Automatic Play upload | Not set up (step 8) |
| Sync | **On** since `apk-23` |
| Notifications of friends' changes | Work through the background sync. Instant push needs Firebase: step 10a |
| Play Console | Internal testing is live. Tick the boxes below as you finish the rest |

**Start here:** step 10a (instant notifications). Then the unticked boxes in step 10, the SMS declaration (step 6), automatic uploads (step 8) and production (step 11).

**New since the first handoff.** None of these adds a permission or a new kind of data, so the Play forms are affected only by chat:
- group chat and comments on expenses, with report and block (needs sync): affects content rating, Data safety and the listing (steps 6, 7 and 10);
- CSV import of a whole trip;
- cost per member on the Summary tab, shareable as text;
- "This was a deposit" for money handed to another member;
- discounts and refunds, off one or several bills.

> **⚠ Don't lose data when moving to the Play version.** Android can't update a GitHub APK to the Play
> version, because the signatures differ, so the old app must be uninstalled, and that **erases its data**.
> The safe way is sync: install a build with sync over the old app, sign in, wait for *Synced just now*, and check on
> a **second phone** that everything is there. Only then uninstall, install from Play and sign in again.
> Sync doesn't carry app settings or unreviewed drafts. The JSON backup is not a way back: the app can't restore one yet.
> GitHub APKs before `apk-20` were debug-signed, so newer GitHub APKs can't update those phones either.

## 1. Create the upload key (once, on your own computer, about 2 min)

```bash
keytool -genkeypair -v -storetype JKS -keystore hisaab-upload.jks \
  -alias upload -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Hisaab, O=Maarugang, C=IN"
base64 -w0 hisaab-upload.jks > hisaab-upload.jks.base64      # macOS: base64 -i hisaab-upload.jks
```
- [x] Keystore created; passwords saved in a password manager; `.jks` backed up **outside** the repo. **Never commit or paste it into chat.**

## 2. Add the GitHub secrets (about 3 min)

GitHub → `nanda-1243/split-expenses` → *Settings → Secrets and variables → Actions → New repository secret*
(or from your computer: `gh secret set NAME < file` / `gh secret set NAME --body '…'`).

- [x] `ANDROID_UPLOAD_KEYSTORE_BASE64`: contents of `hisaab-upload.jks.base64`
- [x] `ANDROID_UPLOAD_KEYSTORE_PASSWORD`
- [x] `ANDROID_UPLOAD_KEY_ALIAS`: `upload`
- [x] `ANDROID_UPLOAD_KEY_PASSWORD`

## 3. Produce a signed build

- [x] Push any commit to `main`, or *Actions → Android APK → Run workflow*.
- [x] Open the new release `apk-<N>` (repo → *Releases*) and check:
  - its notes say **signed with the Play upload key** (not *debug-signed*);
  - the smoke table says **ALIVE** for both the *standard APK* and the *auto-capture APK* (same code as the Play bundle). If not, open `smoke-standard-errors.txt` / `smoke-autocapture-errors.txt` or the matching `-logcat.txt` (search `FATAL`) and fix before continuing;
  - it has `hisaab-<ver>-build<N>-<sha>.aab`: you'll upload this in step 5.

## 4. Create the app in Play Console (about 5 min)

Play Console → *Create app*:
- [x] App name **Hisaab** (if taken, see `docs/play/listing.md` for alternatives) · default language English (India) · **App** · **Free**.
- [x] Accept the declarations. Leave **Play App Signing** on (default).

## 5. First internal-testing release (the first upload must be manual)

- [x] *Testing → Internal testing → Create new release* → upload the `.aab` from step 3.
- [ ] **If Play refuses the bundle because of SMS permissions** (READ_SMS/RECEIVE_SMS need an approved declaration), take one of two paths:
  - **(a, fastest)** set the repository variable `PLAY_INCLUDE_SMS` = `false`, push or re-run the workflow, and upload that new `.aab` (notification capture only). Turn SMS on later (step 6);
  - **(b)** fill the SMS declaration first (step 6, *Sensitive permissions*) and upload once it's accepted.
- [x] Release notes: paste `distribution/whatsnew/whatsnew-en-US`.
- [x] *Testers* tab → create an email list (your Gmail and friends) → save → copy the **opt-in link**.
- [x] *Review release → Start rollout to Internal testing*.
- [ ] On your phone: open the opt-in link → *Become a tester* → install **from Play**. A sideloaded Hisaab on that phone has to be uninstalled first, which **erases its data**: read the warning in §0a before doing that.

## 6. App content (Policy → App content), required before testers outside internal

- [ ] **New page addresses** (31 December 2026: this repository goes private, so the public pages moved). Save all three in Play Console:
  - *Monitor and improve → Policy and programs → App content → Privacy policy → Manage*: `https://nanda-1243.github.io/hisaab/privacy-policy.html`
  - *App content → Data safety → Manage*, the account deletion link: `https://nanda-1243.github.io/hisaab/delete-account.html`
  - *Grow users → Store presence → Store settings → Store listing contact details*, the website: `https://nanda-1243.github.io/hisaab/`
- [x] **Privacy policy URL:** `https://nanda-1243.github.io/hisaab/privacy-policy.html`, once the box above is ticked.
  - [x] Contact email filled in `docs/privacy-policy.md`, `docs/play/listing.md`, `docs/chat-rules.md` and `src/features/chat/contact.ts` (`DEVELOPER_CONTACT`, used by *Report message → Email the developer*).
- [x] **Ads:** No.
- [x] **App access:** all functionality is available without special access (no login needed).
- [x] **Content rating:** questionnaire → category *Utility / productivity*. Answer **Yes** to "users can interact or exchange content" (group chat between invited members, which reaches other people once sync is on); every other answer "No". Expect *Everyone / 3+* with the *Users Interact* notice.
- [x] **Target audience:** 18+.
- [x] **Data safety:** answer as in `docs/play/data-safety.md`. It has one set of answers for builds without sync (now) and one for builds with sync.
- [x] **Account deletion** (part of Data safety): the app has **no account creation** while sync is off. See step 10 before turning sync on.
- [x] **Financial features:** declare *personal finance: budgeting / expense tracking*; no loans, no payments processed by the app.
- [ ] **Sensitive permissions:**
  - **Notification access:** no form; the in-app disclosure screen (*Settings → Auto-capture payments*) is what reviewers look for.
  - **SMS (READ_SMS / RECEIVE_SMS):** a **Permissions Declaration Form** is required. Follow `docs/08-android-release.md` §8a and `docs/play/permissions.md`. Pick the **SMS-based money management** core-functionality exception and record the short demo video described there.
  - Until Google approves it, ship without SMS: **repository variable `PLAY_INCLUDE_SMS` = `false`** (Settings → Secrets and variables → Actions → *Variables*). CI then builds the Play AAB with notification capture only. Once approved, set it to `true` (or delete it; the default is `true`) and push.

## 7. Store listing (Grow → Store presence → Main store listing)

- [x] Short and full description from `docs/play/listing.md`. The copy describes only what works without sync; chat and shared-group lines to add later are listed under it.
- [x] App icon: `docs/play/icon-512.png` · Feature graphic: `docs/play/feature-graphic.png`.
- [x] Phone screenshots: `docs/play/screenshots/01…06*.png` (1080×2400).
- [x] Category **Finance**; contact email; website (repo URL is fine).

## 8. Automatic uploads from CI (optional, recommended)

Full steps: `docs/08-android-release.md` → *Play service account*.
- [ ] Google Cloud project → service account → JSON key → enable **Google Play Android Developer API**.
- [ ] Play Console → *Users and permissions* → invite the service-account email with *Release apps to testing tracks* for Hisaab.
- [ ] GitHub secret `PLAY_SERVICE_ACCOUNT_JSON` = the whole JSON file.
- [ ] After the first manual rollout (step 5): repository **variable** `PLAY_RELEASE_STATUS` = `completed`. Optional: `PLAY_TRACK` (default `internal`).
- [ ] Push a commit → the release notes say *Uploaded to Google Play (internal)* → the update reaches testers through Play.

## 9. Check on a real phone (installed from Play)

- [ ] Opens; onboarding works; add a group, expense and settle-up.
- [ ] *Settings → Auto-capture payments → Turn on* → make a small UPI payment → a draft appears in **Bills → Inbox**.
- [ ] *Settings → Bank SMS → Allow* → *Find older payments* → drafts appear; running it again adds nothing.
- [ ] *Bills → Older bank messages* → *1 year* → *Find older payments*: note how long it takes and whether the app stays usable.
- [ ] A draft for something you typed in by hand shows that entry: *Yes, link it*, then *Undo*; *Pick another*; *It's new*.
- [ ] Pay one shop twice within a few minutes, and add one bill for the sum: both payments share a card, *Yes, link both*. Then open the bill → *Bank payments* → *Unlink* one: the bill shows what is still open, and the payment is back in the inbox.
- [ ] In a group: *Summary → Share with the group → Your photo → Choose photo → Send picture*: the picture that arrives has the photo in it. *Take photo* works too, and *Remove photo* takes it off. The same with *Tower by the lake*: the photo and its credit are in the picture.
- [ ] After the update, *Bills* still shows every waiting message, with the same suggestions as before.
- [ ] Share an order email from Gmail to Hisaab → a draft or enrichment appears.
- [ ] *Settings → Import expenses* → import a CSV (format on that screen); importing again adds nothing.
- [ ] In a group: *Add a discount or refund* → tick a bill → save; the *Summary* tab's cost per member goes down.
- [ ] If anything crashes: *Settings → Diagnostics → Share logs*, or the files in **Downloads/Hisaab/**.

## 10. Shared groups across phones (Supabase sync): do this now

The app side is done. What's left is the Supabase project, which only its owner can set up. **Follow [`docs/11-supabase-setup.md`](docs/11-supabase-setup.md) from top to bottom**; it has every value to enter and a table of problems.

- [x] Create the Supabase project (under a different email account; that's fine).
- [x] Database: paste `supabase/setup.sql` into the SQL Editor → *Hisaab is ready* (guide step 2).
- [x] Email sender: Gmail with an app password (guide step 3).
- [x] **Both** email templates send `{{ .Token }}` (guide step 4).
- [x] GitHub secrets `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`, then run the workflow (guide step 5). The build stops if a secret key is pasted by mistake.
- [ ] Release notes say **sync is on**; test with two phones (guide step 6).
- [x] **Before uploading that `.aab` to Play:** switch Data safety to the *sync on* answers and enter the account deletion URL `https://nanda-1243.github.io/hisaab/delete-account.html` (guide step 7).
- [ ] Reports of chat messages arrive under **Table Editor → message_reports** (`docs/10-chat.md`, *Moderation*).

**Never** put the database password, the `service_role`/secret key or the Gmail app password in GitHub, a file or a chat.

## 10a. Instant notifications (Firebase): do this now

Friends' changes already raise notifications, but only when the app checks in the background (15 minutes at best). To make them instant, **follow [`docs/12-push-setup.md`](docs/12-push-setup.md) from top to bottom**.

- [x] Run `supabase/migrations/20261230000000_push.sql` in the SQL Editor (guide step 1).
- [x] Firebase project with the Android app `app.maarugang.mobile`, Analytics off; `google-services.json` → GitHub secret `GOOGLE_SERVICES_JSON` (step 2).
- [x] Service-account key → Supabase Edge Functions secret `FCM_SERVICE_ACCOUNT` (step 3). **Never in GitHub or a chat.**
- [x] Edge Function `notify` deployed, legacy JWT check off (step 4).
- [ ] Run the workflow; the release notes say **instant push is on**; test with a closed app (step 5).
- [x] When that build goes to Play: Data safety → add *Device or other IDs* (`docs/play/data-safety.md`).

## 10b. New design: update the store listing

- [x] Replace the icon, feature graphic, screenshots and both descriptions with the current files in `docs/play/` (step 7 again). The old teal pictures no longer match the app.

For testers: send them the [user guide](docs/user-guide.md). The app also has a tutorial (*Settings → Tutorial*).

## 11. Production

- [ ] Personal developer accounts created after Nov 2023 must run a **closed test with ≥ 12 testers for 14 days** before production access. Then *Production → Create release* (or promote the tested release).
- [ ] Then delete this file (see the top).

## If something fails

| Symptom | Look at |
|---|---|
| Release title says *smoke test FAILED* | `smoke-<label>-errors.txt` / `-logcat.txt` in that release; `docs/08` §10 |
| Play: "version code already used" | Another upload used that code; push again (CI uses 100 + run number) |
| Play: "signed with the wrong key" | The secrets hold a different keystore than the first upload; Play Console → *App signing → upload key reset* |
| Phone: "App blocked to protect your device" | You installed a sideloaded APK that has notification/SMS access; install from Play instead |
| App closes on launch | `Downloads/Hisaab/hisaab-crash-*.txt` on the phone; `docs/08` §7 |
