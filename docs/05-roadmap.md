# Phase 5 — Build Roadmap

Each milestone ends with something you can install and use. Estimates assume one experienced developer working part time (~15 h/week).

## ✅ M1 — Local-first MVP

**Goal:** a fully usable single-device app that already replaces Splitkaro for one person, with no account needed.

| Area | Delivered |
|---|---|
| Data | SQLite via `expo-sqlite` + Drizzle, generated migrations, seeded categories, soft deletes, `activity_log` audit trail written in the same transaction |
| Splitting | Groups (trip/home/couple/event/other), 1:1 friends (direct groups), personal expenses, split types equal / exact / % / shares / ±adjustment, **multiple payers**, edit + delete + restore |
| Balances | Derived (never stored), per currency, **optimal debt simplification** (bitmask DP ≤16 people, greedy beyond), simplify toggle per group |
| Settle up | Cash recording, **UPI deep link** with an honest "did it go through?" confirmation, "Request via UPI link" share, partial settlements, delete settlement |
| Insights | Period summary (my spend / cash out / net lent, personal vs shared), category bars, 12-month trend, top merchants: **all free, offline** |
| Data ownership | One-tap full JSON backup |
| Server (ready for M2) | Supabase schema + RLS + integrity triggers + LWW `sync_upsert_expense` + analytics functions, verified on Postgres |
| Quality | 39 unit/integration tests (property tests for simplification and reconciliation), strict TS, `expo lint` clean, Android bundle builds, scripted browser E2E of the full flow |

## ✅ M1.5 — Splitkaro feature parity, all free

Built from the reference screenshots. Feature-by-feature mapping is in [06-parity-plan.md](06-parity-plan.md).

| Area | Delivered |
|---|---|
| Money in | Incomes with their own categories, Add income from Home, money-flow view (income vs true spending, savings rate, settle-ups kept separate) |
| Bills | **Bills tab**: paste bank/UPI SMS → parsed drafts (amount, payee, date, UPI ref, account) with OTP/promo/mandate/balance rejection and dedupe → one-tap Add expense / Add as income / Dismiss · **recurring** bills and income (auto-add or remind, month-end clamping, catch-up cap, idempotent) · **rules** ("payee contains swiggy\|zomato → Food") |
| Groups | Expenses / Balances / Summary / Settings tabs · search + lent/borrowed/not-involved filters · Remind (share text + UPI link) · Summary with day-wise totals (trip days / all / custom), per-member **A − B + C − D** statement, category totals, trip checklist · rename, type, trip dates, add/remove member (blocked while they owe), archive, delete only when settled, **CSV export** |
| Lists | Groups list filters by type with "Asha pays you ₹500" previews · global **Balances** (Total / Will pay / Will get / Settled) with Remind and Settle up, add friend |
| Insights | Month stepper, true spending, vs last month and vs 6-month average, daily bars, category donut with drill-down to search, 6-month trend with average line, **forecast**, top merchants, money flow: unlimited |
| Search | Natural language: "paid by Asha last month", "food > 1000", "between 500 and 2k", "in nov" |
| Data | Custom categories (emoji, colour, hide), CSV export of expenses and incomes, JSON backup v2 (incomes, rules, recurring; raw SMS text never exported) |
| Quality | 160 tests (incl. property tests: group statements reconcile with ledger balances over 150 random ledgers), SQLite migration 0001 + Postgres migration with RLS for incomes/rules, browser E2E over 24 screens with a nested-interactive-element a11y gate and zero console errors |

## ✅ M2 — Accounts & Sync

Design: [07-sync-protocol.md](07-sync-protocol.md).

| Area | Delivered |
|---|---|
| Auth | Optional email-code sign-in (Supabase, free tier). Signed out = M1.5 behaviour. One account per device's data; a different account is refused unless local data is erased (typed confirmation) |
| Server | `sync_register`, `sync_push` (per-row savepoints, LWW by rev/updated_at, losers audited), `sync_pull` (gap-safe via `pg_snapshot_xmin`), identity guard trigger, one canonical person per account, system categories seeded, shared-expense categories readable |
| Invites | `create_invite` / `claim_invite`: sha256-only, single-use, 14-day tokens; claim merges an existing identity into the placeholder (references repointed, alias propagated to every phone) |
| Client engine | Batched push, rev-guarded dirty clearing, paged pull in one transaction per page, alias remap, FK placeholders, external categories, refused-edit revert, re-pull on gaining access, scheduler (foreground, 2 s after writes, 60 s poll, backoff) |
| Receipts | Camera/library → 1280 px JPEG → upload after push to a private bucket with membership-checked policies; signed-URL viewing |
| Conflicts | "Someone else edited this at the same time" banner from the server's audit entry |
| Quality | Real-Postgres convergence suite (`npm run test:sync`): invite+claim, concurrent offline edits, deletes, second-device merge, third-user isolation, forged pushes; FakeTransport suite mirrors it; generic dirty/rev audit of every repo mutation; `pg` kept out of the app bundle |

**Next for sync:** Supabase Realtime nudges (`group:<id>` broadcast) to replace the 60 s poll latency; Google sign-in; a per-user invite rate limit.

## M3 — Analytics, Multi-currency & Power Features (≈3 weeks)

1. ~~Charts, drill-down, CSV~~: shipped in M1.5 (react-native-svg donut/bars/line, search drill-down, CSV). Remaining: category-by-month stacked bars (`categoryByMonth` exists).
2. **Custom date-range sheet** for Insights (month stepper exists).
3. **PDF monthly statement** (`expo-print`, HTML template).
4. **Multi-currency**: fetch rates from frankfurter.app (ECB, no key) into `fx_rates`; snapshot `fx_rate_to_base` at entry; currency picker per expense; optional "settle in INR".
5. **Recurring bills**: engine shipped in M1.5 (materialized on app open/foreground). Remaining: `expo-background-task` and a "Rent due tomorrow" local notification.
6. **Budgets** per category with progress bars on Insights.
7. **Search**: natural-language parser shipped in M1.5 (LIKE-based). Upgrade to an FTS5 virtual table if the benchmark needs it.
8. **Smarter categories**: learn the most-used category per normalized merchant.
9. **Benchmark**: seed 50k expenses on a low-end Android device and keep every analytics query under 100 ms (fallback: trigger-maintained `monthly_rollup`).

## M4 — Polish & Store Builds (≈2–3 weeks)

1. Onboarding (name, UPI ID, first group), dark-mode pass, empty states, haptics, VoiceOver/TalkBack audit.
2. Settle-up reminders (`expo-notifications`) and a weekly summary notification.
3. App lock (`expo-local-authentication`), optional SQLCipher DB encryption.
4. **Android SMS / notification auto-logging** (opt-in): a custom Expo module wrapping `NotificationListenerService` (Play-policy-safe) that feeds the existing M1.5 parser (`src/domain/sms.ts`) and Bills inbox.
5. **Builds**: `eas.json` is included. `npx eas-cli@latest build -p android --profile preview` produces an installable **APK**, `--profile production` produces an AAB for Play. iOS uses the same commands for TestFlight. OTA fixes ship with `eas update`.
6. E2E on devices with Maestro flows mirroring `e2e/web-flow.cjs`.

## Beyond
Itemized receipt splitting (on-device OCR via ML Kit), a home-screen quick-add widget, a web dashboard on the same Supabase backend, and a Splitwise/Splitkaro CSV importer.
