# Push setup: instant notifications

When a friend adds, changes or deletes something in a shared group, everyone else gets a notification such as *Asha added “Dinner” · ₹2,640. Your share ₹880.*

Without this setup it still works, only later: the app checks in the background, **every 15 minutes at best**, and phones that save battery hard can take much longer. With it, a closed app hears about a change within seconds.

How it works: the app that made the change calls the Supabase function `notify`, which sends the other members' phones an **empty** Firebase message ("sync now"). Each phone syncs and writes its own notification. Names, amounts and messages never pass through Google.

It's done once, in a browser, and it's free. Do the steps in order.

> **Two different JSON files, two different places.** `google-services.json` (step 2) goes to **GitHub**. The **service account** key (step 3) is a secret and goes only to **Supabase**. Don't put either in the repository or a chat.

## 1. Database update (Supabase)

- [x] Open [`supabase/migrations/20261230000000_push.sql`](../supabase/migrations/20261230000000_push.sql) → **Copy raw file** → Supabase → **SQL Editor** → *New query* → paste → **Run**. It says *Success*; running it twice does no harm.
- [x] Then run this, so the Supabase CLI knows it's applied:
  ```sql
  insert into supabase_migrations.schema_migrations (version, name)
  values ('20261230000000', 'push') on conflict (version) do nothing;
  ```

*(A project set up from a `setup.sql` that already contains the push part doesn't need this step.)*

## 2. Firebase project (Google)

- [x] <https://console.firebase.google.com> → *Create a project* → name `Hisaab`. Turn **Google Analytics off**: the privacy policy says the app has none.
- [x] *Add app* → **Android** → package name `app.maarugang.mobile` (exactly) → register. Leave the SHA-1 empty.
- [x] Download **`google-services.json`**. Skip the remaining steps Firebase shows; the build does them.
- [x] GitHub → `nanda-1243/split-expenses` → *Settings → Secrets and variables → Actions → New repository secret*: name `GOOGLE_SERVICES_JSON`, value = the **whole text** of that file.

## 3. Let Supabase send (the secret part)

- [x] Firebase → ⚙ *Project settings* → **Service accounts** → *Generate new private key*. A second JSON file downloads. **It is a secret.**
- [x] Supabase → **Edge Functions → Secrets** → add `FCM_SERVICE_ACCOUNT`, value = the **whole text** of that second file. Then delete the file from the computer.
- [x] Firebase → *Project settings → Cloud Messaging*: **Firebase Cloud Messaging API (V1)** says *Enabled*. If not, enable it there.

## 4. The function (Supabase)

- [x] Supabase → **Edge Functions** → *Deploy a new function* → *Via editor* → name it exactly **`notify`**.
- [x] Replace all the sample code with [`supabase/functions/notify/index.ts`](../supabase/functions/notify/index.ts) (**Copy raw file**) → **Deploy**.
- [x] In the function's settings, turn **Verify JWT with legacy secret** **off**. The function checks who is calling by itself, in a way that works with both old and new Supabase keys.

*With the CLI instead:* `npx supabase functions deploy notify --no-verify-jwt`.

## 5. Build and test

- [x] GitHub → *Actions → Android build → Run workflow*. The release notes say **instant push is on**.
- [ ] Install that build on two phones, sign in on both with different accounts, and allow notifications when asked.
- [ ] Close the app on phone 2 (swipe it away). Add an expense in the shared group on phone 1. Phone 2 gets the notification within about 10 seconds.

## If it doesn't arrive

| Check | Where |
|---|---|
| Is the phone registered? There should be one row per signed-in phone | Supabase → Table Editor → `device_tokens` |
| Was the function called, and did it fail? | Supabase → Edge Functions → `notify` → Logs. `not configured` = `FCM_SERVICE_ACCOUNT` is missing; `Google refused` = wrong file pasted |
| Notifications allowed? *Group changes* on? Quiet hours (22:00 to 08:00 by default)? | App → Settings → Notifications |
| Xiaomi, Oppo, Vivo, Realme, OnePlus: *Autostart* on, battery set to *No restrictions* | Phone settings → Apps → Hisaab |
| *Force stop* in Android settings blocks everything until the app is opened again | Open the app once |
