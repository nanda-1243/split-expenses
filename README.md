# Hisaab

A free, offline-first expense tracker and bill splitter. Every feature is unlocked: analytics, multi-payer splits, debt simplification and UPI settle-up. No ads, no subscriptions, and your data stays on your phone unless you choose to sync.

> **© 2026 nanda-1243. All rights reserved.** This is not open-source software. You may not use, copy, change or distribute this code without written permission: see [Licence](#licence).

## Quick start

```bash
npm install
npx expo run:android     # or: npx expo run:ios   (development build; expo-sqlite is native)
npm run verify           # typecheck + lint + ~480 unit/integration tests
```

## Using the app

**[User guide](docs/user-guide.md)**: every feature, with pictures. In the app, **Settings → Tutorial** is a two-minute practice trip you tap through; nothing in it is saved.

<p>
<img src="docs/guide/03-home.webp" width="200" alt="Home">
<img src="docs/guide/05-bills.webp" width="200" alt="Bills of a trip">
<img src="docs/guide/13-cost.webp" width="200" alt="Cost per member">
</p>

## Status

M1–M9 are done. Every push to `main` is tested, built and launched on an emulator before it's released. The Google Play launch is in progress: see **[NEXT_STEPS.md](NEXT_STEPS.md)** (temporary handoff; start at §0a). Sync is on in the published builds since `apk-23`; the app still works without an account. Your own build needs the [Supabase setup](docs/11-supabase-setup.md) for shared groups and chat.

## Install / release

- **Google Play** (recommended; includes payment auto-capture): `app.maarugang.mobile`. Being set up; testers will join through the internal-testing opt-in link.
- **APK from GitHub:** every push to `main` publishes a release *apk-N* with a standard APK (installs anywhere), an auto-capture APK, the Play AAB, and emulator smoke-test evidence.
- **Updating:** install a newer GitHub APK over the old one and your data stays (except from builds before `apk-20`, which were signed with a different key: Android refuses the update). Switching between a GitHub APK and the Play version means uninstalling, which **erases the data on that phone**. JSON backups can be exported but not restored yet.
- How builds, signing, versioning, the Play upload and crash diagnostics work: **[docs/08-android-release.md](docs/08-android-release.md)**. Play listing, Data safety, permissions: [docs/play/](docs/play/). Privacy policy: [docs/privacy-policy.md](docs/privacy-policy.md).

## What's in it

**M1:** groups, 1:1 friends, personal expenses · equal / exact / % / shares / ± splits · multiple payers · edit, delete and restore with a full audit log · optimal debt simplification · UPI deep-link and cash settle-up · JSON backup.

**M2 / M3:** optional sync and shared groups (Supabase), invites, receipts · 30+ currencies with ECB rates · budgets · custom-range insights, category-by-month bars, PDF statements · categories learned from your history · local notifications (bills, budgets, nudges) · fast at 50k expenses.

**M9:** seven looks to choose from (Bahi khata, Station board, Faces, Silent, Minimal, Professional, Classic) in light and dark · notifications when friends add or change something.

**M5 / M6:** Google Play build with bank-SMS and payment-notification capture, Share to Hisaab · group chat and comments on expenses (with sync), with report and block.

**M7:** cost per member (what the trip cost each person, whoever paid), shareable as a picture (on a drawn background, a photo from the app or your own) or as text · deposits: money handed to another member moves balances but isn't spending · discounts and refunds as separate entries, off one or several bills and shared the way those bills were.

**M1.5 (Splitkaro parity, everything free):** incomes and money flow · Bills tab (paste bank SMS → drafts, recurring bills/income, auto-categorize rules) · group tabs with Remind, day-wise and A/B/C/D summaries, trip checklist, member management and CSV export · global Balances · Insights with donut, daily bars, 6-month trend, comparisons and forecast · natural-language search · custom categories.

## Turn on sync (optional)

The app is complete without an account. To add backup, use on several phones, and shared groups with friends:

**Follow [docs/11-supabase-setup.md](docs/11-supabase-setup.md)**: every step, in a browser, no tools needed. In short:

1. Create a free Supabase project, paste [`supabase/setup.sql`](supabase/setup.sql) into its SQL Editor and run it.
2. Connect an email sender (Gmail with an app password), and put `{{ .Token }}` in **both** the *Confirm signup* and *Magic Link* email templates.
3. Add the project URL and the public anon/publishable key as GitHub secrets `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (or in `.env.local` for local work). Never the `service_role` or secret key.
4. Build again. *You & settings → Account & sync* now offers sign-in. The person who has the group taps **Share group link** and sends one message to everybody; friends open the link or paste the message under *Groups → Join with an invite*, and pick their own name. **Invite** next to a member makes a message for that person only.

People can [delete their account](docs/delete-account.md) in the app. Bills in shared groups stay for the other members.

**Notifications:** when a friend adds or changes something in a shared group, the others are told. Out of the box that relies on the background sync (15 minutes at best); [docs/12-push-setup.md](docs/12-push-setup.md) makes it instant.

How sync works (LWW per row, expense aggregates, gap-safe cursor, identity merge on invite): [docs/07-sync-protocol.md](docs/07-sync-protocol.md).

## Project layout

```
src/
  app/            expo-router screens: (tabs)/ index, groups, insights, bills; expense/new; income/new; group/[id]; settle;
                  person/[id]; balances; search; settings; categories
  features/group/ group screen tabs (Expenses, Balances, Summary, Settings)
  domain/         pure TypeScript with no RN imports: money, splits, balances, simplify, upi, categorize, csv, sms,
                  recurring, rules, search, forecast, remind, trip
  db/             schema.ts (Drizzle) → migrations-sql/ (generated) → migrations.ts (bundled)
    repo/         transactional writes + read models (same code runs on expo-sqlite and better-sqlite3)
    queries/      analytics, group reports, search
  sync/           M2 sync: protocol (contract), engine, mapping, remap, transports, scheduler, auth
  features/       group tabs, receipts (capture + upload), sync banners
  hooks/          useDbQuery (useSyncExternalStore), useForegroundJobs (recurring materialization on resume)
  ui/             theme, components, Segmented, charts/ (react-native-svg donut, bars, line)
supabase/migrations/   Postgres schema, RLS, integrity triggers, sync RPC, analytics functions (M2 backend)
test/                  vitest: domain + real-SQLite repository tests
scripts/               bundle-migrations.mjs, pg-smoke-test.sh
e2e/web-flow.cjs       Playwright script for the full user flow on Expo web
e2e/tutorial.cjs       Taps through the tutorial in each look
e2e/manual.cjs         Takes the user guide's pictures (setup: e2e/trip-phone.cjs)
e2e/sync-flow.cjs      Two phones sharing a group, against a local Postgres (usage at the top of the file)
docs/                  spec, architecture, schema, UX, roadmap, sync, Android release, capture, chat; play/ has the store listing kit
```

## Scripts

| Command | What |
|---|---|
| `npm test` | Domain + database tests (vitest, in-memory SQLite) |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / `expo lint` |
| `npm run db:generate` | After editing `src/db/schema.ts`: generate SQL migration and re-bundle |
| `npm run test:pg` | Apply Supabase migrations to a throwaway local Postgres and check RLS, integrity, sync and analytics |
| `npm run bench` | Seed 50k expenses and time every screen's queries (p50/p95); `--indexes`, `KEEP_DB=1` options in `scripts/bench.ts` |
| `npm run test:sync` | Two/three simulated phones syncing through real local Postgres with the real migrations + RLS |
| `npm run e2e:web` | With `npx expo start --web` running: drive the full flow in Chromium (needs `playwright`) |

### Notes
- **Web** is a dev and testing target only. expo-sqlite on web needs cross-origin isolation. `metro.config.js` adds the headers to bundles, but the Expo dev server doesn't add them to the HTML document, so the E2E script injects them. Real web hosting must send `COEP: credentialless` and `COOP: same-origin`.
- **Diagnostics:** every console line, startup checkpoint and uncaught error is written to an on-device log (`modules/crash-log`, installed in `Application.onCreate` before any JS). A crash also saves a report with the stack and this process's logcat to `Downloads/Hisaab/`; the previous run's abnormal exit (native crash, ANR) is recorded on the next start. Settings → Diagnostics → *Share logs*. Render errors show a recovery screen with the same button instead of closing.
- **Import:** Settings → Import expenses (CSV): `group,date,description,category,amount,currency,paid_by,split` with `Name=amount;…` lists, plus an optional `type` column (`expense`, `deposit` or `discount`; amounts are always positive) and `time` (`21:30` or `9:30 PM`). Duplicates are skipped, so re-importing is safe.
- **Discounts** are stored as expenses with negative amounts (payers and splits too); **deposits** are settlements with `kind = 'deposit'`. Queries over expenses must allow for negative amounts.
- Money is always an integer of minor units (paise). Balances are always derived from the ledger, never written by app code: `balance_totals` is maintained by SQLite triggers and verified against a from-scratch sum in tests.
- **Migrations:** after editing `src/db/schema.ts`, run `npm run db:generate` and rename the generated file. Never `DROP` an index or table in a migration: on expo-sqlite a fresh install runs every migration in one session, and a drop fails with "database table is locked" while earlier statements on that table are unfinalized. Add new objects instead.

## Docs
1. [Product research & feature spec](docs/01-product-spec.md)
2. [Architecture & stack](docs/02-architecture.md)
3. [Schema & core logic](docs/03-schema-and-logic.md)
4. [UI/UX blueprint](docs/04-ux-blueprint.md)
5. [Roadmap](docs/05-roadmap.md)
6. [Splitkaro parity plan](docs/06-parity-plan.md)
7. [Sync protocol (M2)](docs/07-sync-protocol.md)
8. [Android builds & Google Play release](docs/08-android-release.md)
9. [Direct capture: SMS, notifications, share](docs/09-data-capture.md)
10. [Group chat & expense comments](docs/10-chat.md) · [chat rules](docs/chat-rules.md)

## Licence

Copyright © 2026 nanda-1243. All rights reserved.

- **The code:** no part of this repository may be used, copied, changed, built, published or distributed without written permission. The full terms are in [LICENSE](LICENSE).
- **To ask:** write to **nandagopal1000gb@gmail.com** with who you are, which part you want and what for. Only a written yes gives permission.
- **The app:** anyone may install Hisaab from Google Play or from this repository's releases, and use it for their own expenses.
- **Made by others:** the starter code, icons, fonts, photos and packages keep their own licences. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
