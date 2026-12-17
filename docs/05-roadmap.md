# Phase 5 — Build Roadmap

Each milestone ends with something you can install and use. Estimates assume one experienced developer working part time (~15 h/week).

## ✅ M1 — Local-first MVP (this commit)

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

## M2 — Accounts & Sync (≈3–4 weeks)

1. **Supabase project**: `supabase init`, apply `supabase/migrations`, and enable the email-OTP and Google providers (avoid phone OTP, since SMS costs money).
2. **Auth screens**: optional sign-in from the *You* tab. The app keeps working signed out.
3. **Claiming identities**: on first sign-in, set `people.user_id` on the device's self person. Share an invite link `hisaab://join/<groupId>?p=<personId>&t=<token>` so a friend can claim their placeholder; the Edge Function `claim_person` validates the token.
4. **Sync engine** (`src/sync/`):
   - Push: `select … where dirty = 1` per table → RPC (`sync_upsert_expense`, and plain upserts for people/groups/members/settlements/activity) → mark `dirty = 0`, store `server_seq`.
   - Pull: `*_since(cursor)` → apply in one transaction → `emitChange()`.
   - Triggers: app foreground, NetInfo back online, 2 s debounce after writes, Supabase Realtime broadcast `group:<id>`.
   - Tests: two in-memory clients plus local Supabase (`supabase start`) in CI, covering concurrent edits, offline deletes and claim merges.
5. **Receipts**: `expo-image-picker` → `expo-image-manipulator` (1280 px, JPEG 0.6) → local file → upload queue → Storage `receipts/<group>/<expense>.jpg`.
6. **Conflict UX**: "Edited by Asha while you were offline" banner, using the activity entry written by the server.

**Exit criteria:** two phones edit the same group offline, reconnect, and converge. RLS tests prove isolation.

## M3 — Analytics, Multi-currency & Power Features (≈3 weeks)

1. **Charts**: `victory-native` + `@shopify/react-native-skia` for an interactive donut (tap → drill-down), a monthly line (my spend vs cash out) and category-by-month stacked bars (`categoryByMonth` already exists).
2. **Drill-down screen**: expense list filtered by category, merchant, group, date range and person; custom range sheet.
3. **Exports**: CSV (`expo-file-system` + `expo-sharing`) and a **PDF monthly statement** (`expo-print`, HTML template).
4. **Multi-currency**: fetch rates from frankfurter.app (ECB, no key) into `fx_rates`; snapshot `fx_rate_to_base` at entry; currency picker per expense; optional "settle in INR".
5. **Recurring bills**: `recurring_rules` engine (pure `nextOccurrence()` with tests), materialized on app open plus `expo-background-task`; "Rent due tomorrow" local notification.
6. **Budgets** per category with progress bars on Insights.
7. **Search**: SQLite FTS5 virtual table over description/merchant/notes.
8. **Smarter categories**: learn the most-used category per normalized merchant.
9. **Benchmark**: seed 50k expenses on a low-end Android device and keep every analytics query under 100 ms (fallback: trigger-maintained `monthly_rollup`).

## M4 — Polish & Store Builds (≈2–3 weeks)

1. Onboarding (name, UPI ID, first group), dark-mode pass, empty states, haptics, VoiceOver/TalkBack audit.
2. Settle-up reminders (`expo-notifications`) and a weekly summary notification.
3. App lock (`expo-local-authentication`), optional SQLCipher DB encryption.
4. **Android SMS / notification auto-logging** (opt-in): a custom Expo module wrapping `NotificationListenerService` (Play-policy-safe), a regex parser for UPI/bank formats with fixture tests, and an Inbox for one-tap confirm.
5. **Builds**: `eas.json` is included. `npx eas-cli@latest build -p android --profile preview` produces an installable **APK**, `--profile production` produces an AAB for Play. iOS uses the same commands for TestFlight. OTA fixes ship with `eas update`.
6. E2E on devices with Maestro flows mirroring `e2e/web-flow.cjs`.

## Beyond
Itemized receipt splitting (on-device OCR via ML Kit), a home-screen quick-add widget, a web dashboard on the same Supabase backend, and a Splitwise/Splitkaro CSV importer.
