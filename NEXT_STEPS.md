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
  - [docs/privacy-policy.md](docs/privacy-policy.md): the Play privacy policy URL.
  - [docs/play/](docs/play): listing text, Data safety answers, permissions, screenshots, icon, feature graphic.

**What Claude can't do from a cloud session:** set GitHub secrets, use Play Console, or create Google Cloud service accounts. Those steps need a person (or Claude with
browser/computer access to *your* accounts). Everything in the repo is ready for them.

## 1. Create the upload key (once, on your own computer, about 2 min)

```bash
keytool -genkeypair -v -storetype JKS -keystore hisaab-upload.jks \
  -alias upload -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Hisaab, O=Maarugang, C=IN"
base64 -w0 hisaab-upload.jks > hisaab-upload.jks.base64      # macOS: base64 -i hisaab-upload.jks
```
- [ ] Keystore created; passwords saved in a password manager; `.jks` backed up **outside** the repo. **Never commit or paste it into chat.**

## 2. Add the GitHub secrets (about 3 min)

GitHub → `nanda-1243/split-expenses` → *Settings → Secrets and variables → Actions → New repository secret*
(or from your computer: `gh secret set NAME < file` / `gh secret set NAME --body '…'`).

- [ ] `ANDROID_UPLOAD_KEYSTORE_BASE64`: contents of `hisaab-upload.jks.base64`
- [ ] `ANDROID_UPLOAD_KEYSTORE_PASSWORD`
- [ ] `ANDROID_UPLOAD_KEY_ALIAS`: `upload`
- [ ] `ANDROID_UPLOAD_KEY_PASSWORD`

## 3. Produce a signed build

- [ ] Push any commit to `main`, or *Actions → Android APK → Run workflow*.
- [ ] Open the new release `apk-<N>` (repo → *Releases*) and check:
  - its notes say **signed with the upload key** (not debug);
  - the smoke table says **ALIVE** for both `standard` and `play`. If not, open `smoke-<label>-errors.txt` / `smoke-<label>-logcat.txt` (search `FATAL`) and fix before continuing;
  - it has `hisaab-<ver>-build<N>-<sha>.aab`: you'll upload this in step 5.

## 4. Create the app in Play Console (about 5 min)

Play Console → *Create app*:
- [ ] App name **Hisaab** (if taken, see `docs/play/listing.md` for alternatives) · default language English (India) · **App** · **Free**.
- [ ] Accept the declarations. Leave **Play App Signing** on (default).

## 5. First internal-testing release (the first upload must be manual)

- [ ] *Testing → Internal testing → Create new release* → upload the `.aab` from step 3.
- [ ] **If Play refuses the bundle because of SMS permissions** (READ_SMS/RECEIVE_SMS need an approved declaration), take one of two paths:
  - **(a, fastest)** set the repository variable `PLAY_INCLUDE_SMS` = `false`, push or re-run the workflow, and upload that new `.aab` (notification capture only). Turn SMS on later (step 6);
  - **(b)** fill the SMS declaration first (step 6, *Sensitive permissions*) and upload once it's accepted.
- [ ] Release notes: paste `distribution/whatsnew/whatsnew-en-US`.
- [ ] *Testers* tab → create an email list (your Gmail and friends) → save → copy the **opt-in link**.
- [ ] *Review release → Start rollout to Internal testing*.
- [ ] On your phone: open the opt-in link → *Become a tester* → install **from Play**. Uninstall any sideloaded Hisaab first: different signatures can't update each other.

## 6. App content (Policy → App content), required before testers outside internal

- [ ] **Privacy policy URL:** `https://github.com/nanda-1243/split-expenses/blob/main/docs/privacy-policy.md`.
  - [x] Contact email filled in `docs/privacy-policy.md`, `docs/play/listing.md`, `docs/chat-rules.md` and `src/features/chat/contact.ts` (`DEVELOPER_CONTACT`, used by *Report message → Email the developer*).
- [ ] **Ads:** No.
- [ ] **App access:** all functionality is available without special access (no login needed).
- [ ] **Content rating:** questionnaire → category *Utility / productivity*. Answer **Yes** to "users can interact or exchange content" (group chat between invited members); every other answer "No". Expect *Everyone / 3+* with the *Users Interact* notice.
- [ ] **Target audience:** 18+.
- [ ] **Data safety:** answer exactly as in `docs/play/data-safety.md`.
- [ ] **Financial features:** declare *personal finance: budgeting / expense tracking*; no loans, no payments processed by the app.
- [ ] **Sensitive permissions:**
  - **Notification access:** no form; the in-app disclosure screen (*Settings → Auto-capture payments*) is what reviewers look for.
  - **SMS (READ_SMS / RECEIVE_SMS):** a **Permissions Declaration Form** is required. Follow `docs/08-android-release.md` §8a and `docs/play/permissions.md`. Pick the **SMS-based money management** core-functionality exception and record the short demo video described there.
  - Until Google approves it, ship without SMS: **repository variable `PLAY_INCLUDE_SMS` = `false`** (Settings → Secrets and variables → Actions → *Variables*). CI then builds the Play AAB with notification capture only. Once approved, set it to `true` (or delete it; the default is `true`) and push.

## 7. Store listing (Grow → Store presence → Main store listing)

- [ ] Short and full description from `docs/play/listing.md`.
- [ ] App icon: `docs/play/icon-512.png` · Feature graphic: `docs/play/feature-graphic.png`.
- [ ] Phone screenshots: `docs/play/screenshots/01…06*.png` (1080×2400).
- [ ] Category **Finance**; contact email; website (repo URL is fine).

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
- [ ] *Settings → Bank SMS → Allow* → *Import the last 90 days* → drafts appear; running it again adds nothing.
- [ ] Share an order email from Gmail to Hisaab → a draft or enrichment appears.
- [ ] *Settings → Import expenses* → import a CSV (format on that screen); importing again adds nothing.
- [ ] If anything crashes: *Settings → Diagnostics → Share logs*, or the files in **Downloads/Hisaab/**.

## 10. Optional: shared groups across phones (Supabase sync)

- [ ] Follow README → *Turn on sync*: create a free Supabase project, apply `supabase/migrations`, enable email OTP, then add
      `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` as GitHub **secrets** and expose them to the build steps
      in `android-apk.yml` (`env:`). Without them the app runs fully offline.
- [ ] Group chat needs sync too: friends must join each group from an invite. In Supabase, check that **Database → Publications → supabase_realtime** includes `messages` (the migration adds it when the publication exists), so open chats update live. Review reports under **Table editor → message_reports** (see `docs/10-chat.md`, *Moderation*).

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
