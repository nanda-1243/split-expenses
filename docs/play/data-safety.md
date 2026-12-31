# Google Play: Data safety form answers

Answers for *Play Console → Policy → App content → Data safety*. They're accurate to the code as of build 17, versionCode 117 (27 December 2026). Re-check them whenever a feature that sends data is added.

Google's definitions decide the answers:
- **Collected** means data transmitted *off the device* (to us or a third party).
- **Processed only on device** is **not** "collected".
- **Shared** means transferred to a third party.

## Overview section

| Question | Answer | Why |
|---|---|---|
| Does your app collect or share any of the required user data types? | **Yes** | Only because of *optional* sync: the email address, financial info and group chat messages uploaded to the sync backend when the user signs in. Without sign-in nothing is collected. |
| Is all of the user data collected by your app encrypted in transit? | **Yes** | Sync uses HTTPS (Supabase); exchange-rate lookups use HTTPS |
| Do you provide a way for users to request that their data is deleted? | **Yes** | Local: *Settings → Privacy & security → Erase*. Synced data: *Account & sync → Delete account…* in the app, or by email ([delete-account.md](../delete-account.md)). |

**Which answers to use.** Builds so far ship **without** sync (no `EXPO_PUBLIC_SUPABASE_URL`), so nothing is collected and there's no sign-in:
- **Now, sync off:** answer **No** to the first question, and say the app doesn't let users create an account. The data-type table below doesn't apply.
- **When a build with sync goes to Play:** change the first question to **Yes** and use everything below, in the same release. Account creation method: *other* (a code sent by email, no password). Account deletion URL: `https://github.com/nanda-1243/split-expenses/blob/main/docs/delete-account.md`. The app also deletes accounts itself, under *Account & sync → Delete account…*.

Deposits, discounts, cost per member and CSV import send nothing off the phone.

## Data types (only if "Yes" above)

| Data type | Collected | Shared | Optional? | Purposes | Notes |
|---|---|---|---|---|---|
| Personal info → **Email address** | Yes | No | Optional (only to sign in for sync) | App functionality, Account management | Supabase Auth email code |
| Personal info → **Name** | Yes | No | Optional | App functionality | Display names of you and people you add, synced so group members see the same names |
| Financial info → **Other financial info** | Yes | No | Optional | App functionality | Expenses, settle-ups, incomes, budgets, synced only when signed in |
| Financial info → **Purchase history** | No | No | n/a | n/a | Not collected |
| Photos and videos → **Photos** | Yes | No | Optional | App functionality | Receipt photos, uploaded only when signed in with sync on. The photo someone picks as the background of a shared picture stays on the phone, so it isn't collected |
| Messages → **Other in-app messages** | Yes | No | Optional (only with sync on) | App functionality | Group chat messages and expense comments, synced to the backend so members of that group receive them. Delivery to the members the user writes to is a user-initiated transfer, so under Play's definitions it isn't *sharing*. Message reports go only to the developer |
| Messages → **SMS or MMS** | **No** | No | n/a | n/a | The Play build reads bank/UPI transaction SMS (`READ_SMS`/`RECEIVE_SMS`) and payment notifications, but the text is processed **on device only**, not kept, and never transmitted, so under Play's definitions it isn't *collected*. It isn't in Android's own backup either. The parsed amount/merchant only leaves the phone as part of an expense the user saves, and only with sync on (see Financial info) |
| Device or other IDs → **Device or other IDs** | Yes | No | Optional (only when signed in, in builds with push) | App functionality | The Firebase push token of the phone, stored with the account so friends' changes arrive at once. Answer *No* while the release notes say "instant push is off" |
| App activity, Web browsing, Location, Contacts, Calendar, Audio, Files, Health, App info & performance | No | No | n/a | n/a | No analytics or crash reporting. Crash logs stay on the device unless the user shares them manually (user-initiated sharing isn't "collection") |

For each collected type, Play asks:
- **Is this data processed ephemerally?** No.
- **Is this data required or can users choose?** Users can choose: sync is optional.
- **Purposes:** App functionality (+ Account management for email). Not analytics, ads, personalization or fraud prevention.

## Third parties
- **Google (Firebase Cloud Messaging)** delivers empty wake-up messages as a *service provider*. No Firebase Analytics or Crashlytics is included.
- **Supabase** acts as a *service provider* processing data on our behalf. Per Play's definition this is **not "sharing"**.
- **api.frankfurter.app** receives only currency codes and dates. That isn't user data, so nothing to declare.

## Security practices
- Data encrypted in transit: **Yes**
- Deletion mechanism: **Yes**
- Committed to Play Families Policy: **No** (not a children's app)
- Independent security review: **No**
