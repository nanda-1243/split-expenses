# Supabase setup: turn on sync

Sync lets friends see the same group on their own phones, and backs up each person's data. The app keeps its own database on every phone and works offline; Supabase is the shared copy in the middle. Until the two values in step 5 are set, builds have sync **off**.

Everything here is done once, in a browser, by whoever owns the Supabase project. It can be any email account: it doesn't have to match the GitHub or Play account.

> **Never share or commit** the database password, the `service_role` / *secret* key, or the Gmail app password. The only two values that leave Supabase are the **Project URL** and the **anon / publishable** key. Both are public by design: they ship inside the app, and the database rules decide who sees what.

## 1. Project

- [ ] Create a project named `hisaab` (free plan). Region: **Mumbai (ap-south-1)** if offered, otherwise the nearest one.
- [ ] Save the database password in a password manager. The app never needs it.

## 2. Database

- [ ] Open [`supabase/setup.sql`](../supabase/setup.sql) on GitHub and use **Copy raw file**.
- [ ] Supabase → **SQL Editor** → *New query* → paste **all** of it → **Run**. If Supabase warns about destructive operations, continue: the project is new and empty.
- [ ] The result says **Hisaab is ready** with **20** tables.

It is all or nothing: on an error nothing is changed, so copy the error message and stop. Running it twice is refused with *already set up* and does no harm. It creates the tables, the access rules (RLS), the sync functions, the private `receipts` bucket and live chat updates.

*With the CLI instead:* `npx supabase link --project-ref <ref>`, then `npx supabase db push`. Use one way or the other; the SQL file records its versions, so later `db push` runs apply only what is new.

Check:
- [ ] **Table Editor**: `groups`, `expenses` and the others are there, none marked *Unrestricted*.
- [ ] **Storage**: a bucket `receipts`, **not** public.
- [ ] **Database → Publications → supabase_realtime**: includes `messages`.

## 3. Email sender (before the templates)

People sign in with a code sent by email. Supabase's built-in sender is only for trying things out: it allows [2 emails an hour](https://supabase.com/docs/guides/auth/rate-limits), and may refuse addresses outside the project team. Use a Gmail account instead:

- [ ] In that Google account: turn on **2-Step Verification**, then create an **App password** (<https://myaccount.google.com/apppasswords>), name it `Hisaab`.
- [ ] Supabase → **Authentication → Emails → SMTP Settings** → enable custom SMTP:

  | Field | Value |
  |---|---|
  | Sender email | the Gmail address |
  | Sender name | `Hisaab` |
  | Host | `smtp.gmail.com` |
  | Port | `465` |
  | Username | the Gmail address |
  | Password | the 16-letter app password, without spaces |

- [ ] **Authentication → Rate Limits**: emails per hour at least `30`.

## 4. Sign-in and email templates

- [ ] **Authentication → Sign In / Providers → Email**: enabled. *Allow new users to sign up* on, *Confirm email* on.
- [ ] **Authentication → Emails → Templates**: change **both** templates below. New users get the first one and returning users the second; if only one is changed, some people get a link instead of a code and can't sign in.

  **Confirm signup** and **Magic Link**, same content:
  - Subject: `Your Hisaab code: {{ .Token }}`
  - Body:
    ```html
    <h2>Your Hisaab code</h2>
    <p>Enter this code in the app:</p>
    <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
    <p>It works for one hour. If you didn't ask for it, ignore this email.</p>
    ```

The app accepts codes of 6 to 10 digits, so the *Email OTP length* setting can stay as it is.

## 5. Give the app the two public values

- [ ] Supabase → **Project Settings → API** (or the **Connect** button): copy the **Project URL** (`https://<ref>.supabase.co`) and the **anon** or **publishable** key. Not `service_role`, not *secret*.
- [ ] GitHub → `nanda-1243/split-expenses` → *Settings → Secrets and variables → Actions → New repository secret*:
  - `EXPO_PUBLIC_SUPABASE_URL`
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- [ ] *Actions → Android build → Run workflow*. The new release's notes say **sync is on**.

For local development, put the same two lines in `.env.local` (git-ignored).

## 6. Test before friends join

Use two phones, or one phone and an emulator, with two email addresses. Use a throwaway group.

- [ ] Phone 1: *Settings → Account & sync* → sign in with the code → **Synced just now**.
- [ ] Phone 1: group → *Settings* tab → **Share group link** (or **Invite** next to one member) → send it to phone 2.
- [ ] Phone 2: tap the link, or *Groups → Join with an invite* and paste the whole message → sign in → pick your name → **Join as …**. The group and the right balance appear.
- [ ] Add an expense on each phone. Each shows up on the other within about a minute, or straight away with *Sync now*.
- [ ] Attach a receipt photo on one phone and open it on the other.
- [ ] Phone 2: *Account & sync → Delete account…*. Phone 1 still has the bills; **Authentication → Users** in Supabase no longer lists that email.

## 6a. Instant notifications (optional, recommended)

Follow [12-push-setup.md](12-push-setup.md). A new project already has its step 1.

## 7. Before a build with sync goes to Google Play

- [ ] *App content → Data safety*: switch to the **sync on** answers in [`docs/play/data-safety.md`](play/data-safety.md).
- [ ] Account deletion URL: `https://github.com/nanda-1243/split-expenses/blob/main/docs/delete-account.md`.
- [ ] Upload the new `.aab` in the same release, then add the sync lines from [`docs/play/listing.md`](play/listing.md).

## For the group

- **Only one person uploads the group.** Friends join from an invite; if they create the group or import the CSV themselves, there will be two copies.
- **Send the group link to the group's chat.** Each friend picks their own name, and so takes over the right balance. It works for 7 days, and any member can switch it off. For one friend, use **Invite** next to their name: that message is only for them, works once and expires after 14 days.
- **Say this before friends sign in:** the owner of the Supabase project can see everything that is synced, including personal expenses and income. Other members see only the groups they share.

## Good to know

- **Pausing:** free projects can [pause after about a week without use](https://supabase.com/docs/guides/platform/free-project-pausing). Phones keep working; sync resumes after *Restore project* in the dashboard.
- **Deleting an account by email request:** ask the person to use the app. If they can't, run this in the SQL Editor with their email. It does the same as the button in the app, except for receipt photos, which you remove under *Storage → receipts*:
  ```sql
  begin;
  select set_config('request.jwt.claim.sub', id::text, true),
         set_config('request.jwt.claims', json_build_object('sub', id)::text, true)
    from auth.users where email = 'person@example.com';
  select public.account_receipt_paths();  -- the photos to remove
  select public.delete_account();
  commit;
  ```

| Problem | Likely cause |
|---|---|
| The email has a link, not a code | Only one of the two templates was changed (step 4) |
| No email arrives | SMTP not saved, wrong app password, or the hourly limit; see **Logs → Auth** |
| "Sync isn't set up in this build" | The build was made before the two secrets were added; run the workflow again |
| "permission denied" or "function not found" | `setup.sql` didn't finish; run it again and read the message |
| "Couldn't reach the server" on every phone | The project is paused; open the dashboard and restore it |
