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

## ✅ M3 — Analytics, Multi-currency & Power Features

| Area | Delivered |
|---|---|
| Multi-currency | 30+ currencies; ECB rates (frankfurter.app, no key) cached locally with nearest-day/inverse/EUR-cross fallbacks; per-entry rate snapshot (`fx_rate_to_base` = base minor per minor unit, so JPY/BHD convert exactly); offline → typed rate, never a silent 1:1; group default currency; settle a USD debt by UPI in ₹ (recorded in USD) |
| Budgets | Monthly per-category or overall budgets on your share, converted, with month-end projection (ok / warn / over); synced owner-only (local + Supabase migrations, `budgets` in the sync protocol) |
| Insights | Month or custom range (presets, "vs previous N days"), category-by-month stacked bars, weekly/monthly bars for long ranges, budget card |
| Statement | PDF monthly/range statement (`expo-print`): totals, categories, group balances, every expense with your share, settle-ups; HTML fully escaped, no external resources |
| Smarter categories | Rule > your usual category for that merchant (normalized, 12 months, ≥ 2 uses) > keyword guess, in the editor and the SMS inbox |
| Notifications | Local only: bill due (evening before / morning), budget 80% / 100%, opt-in settle-up nudge and weekly summary, quiet hours, deep links, daily background task (`expo-background-task`) |
| Performance | 50k-expense benchmark (`npm run bench`): every Home/Groups/Balances/Insights/Search/Statement query < 100 ms here. Balances read trigger-maintained `balance_totals` (cold rebuild 306 ms → 2 ms), cached per `total_changes()`; covering payer/split indexes; property tests prove the totals equal a from-scratch sum under edits, moves, restores, raw writes and identity merges |

Remaining from the original M3 list: none. Device-side numbers (3–6× slower than the benchmark machine) to be confirmed in M4 on a low-end Android phone.

## ✅ M4 — Polish & Builds

| Area | Delivered |
|---|---|
| Onboarding | 3 skippable steps (welcome, name + UPI, how to start); existing users and deep links never see it |
| Dark mode & a11y | WCAG AA contrast enforced by a test over the palette (light + dark); every input labelled, every screen has headings, signed amounts read as "you owe ₹200", 44 px targets, reduce-motion respected; haptics on save/settle/toggles |
| App lock | Opt-in biometric/PIN lock with timeout, never locks you out (falls back to device credential, disables itself with a notice if the lock disappears); hide in recents + block screenshots; privacy screen with typed-ERASE wipe |
| Auto-capture (Android) | Local Expo module with a NotificationListenerService for 13 payment/bank/SMS apps → on-device queue → Bills inbox drafts; dedupes against pasted SMS by UPI ref and by cross-app twin matching; nothing leaves the phone. Shipped as a separate `-autocapture` APK: Play Protect blocks sideloaded apps that bind a notification listener, so the standard APK excludes the module (CI checks its manifest) |
| Builds | GitHub Actions builds an installable APK on every push to `main` (after typecheck, lint, tests) and publishes it under Releases. Store builds: `eas build --profile production` (AAB) with a real keystore |
| Security notes | No analytics/ads/crash SDKs (dependency audit); SQLCipher deliberately deferred with a documented plan (docs/02-architecture.md §4) |

Not done (needs a physical device or a store account): Maestro device E2E, timing on a low-end Android phone, Play Store listing, iOS TestFlight.

## M5 — Google Play release & direct capture

Application id `app.maarugang.mobile`. Details: [08-android-release.md](08-android-release.md), [09-data-capture.md](09-data-capture.md).

| Area | Delivered |
|---|---|
| Direct capture | **Bank SMS** (live receiver + older messages up to a year back, Play build), **payment-app notifications** (GPay, PhonePe, Paytm, CRED, BHIM, Amazon Pay, bank apps; Play build), **Share to Hisaab** (order emails/receipts/SMS text, any build), paste SMS, CSV expense import. One dedupe scheme across all of them: UPI-ref keys, per-source keys, cross-source twins |
| Builds | Standard sideload APK (no notification/SMS access, so Play Protect allows it), Play AAB + auto-capture APK, upload-key signing, versionCode = 100 + run number, emulator smoke test of both APKs on every push, automatic upload to a Play track |
| Store kit | Privacy policy, Data safety answers, permissions & SMS-declaration plan, listing text, screenshots, original icon + feature graphic |
| Diagnostics | Crash logger starts before `Application.onCreate`; reports in Downloads/Hisaab; Settings → Diagnostics → Share logs |

Remaining (owner tasks, see `NEXT_STEPS.md` while it exists, then docs/08): upload key + secrets, Play Console app + first manual internal release, SMS permissions declaration, service account for automatic uploads, closed test (12 testers × 14 days) → production.

**Later (deliberately deferred):** bank statement import. SMS + notification capture cover day-to-day use; a statement importer only adds history older than the year of SMS the app can read and SMS that were deleted or never sent. When it's built, start with **password-protected PDF** (what bank apps and e-mailed statements provide), then Excel/CSV from net banking.

## ✅ M6 — Group chat & expense comments

Details: [10-chat.md](10-chat.md).

| Area | Delivered |
|---|---|
| Chat | Chat tab per group (paginated, day separators, edit/delete your own), comments on any group expense, unread chip + Groups tab badge, "local only" banner until someone can receive |
| Sync | `messages` row table on the existing protocol (offline queue, LWW), RLS member-read / author-write, identity merge repoints authors, optional Supabase Realtime nudge while a chat is open |
| Moderation | One-time chat rules, report (server `message_reports`, developer-only) and block (local, reversible), per Play's user-generated-content policy |
| Notifications | Local "New message in <group>" after a sync (Group messages toggle, quiet hours, deep link) |

**Follow-up:** push notifications through FCM (Edge Function plus device tokens; plan in 10-chat.md). Until then, messages arrive when the app syncs.

## ✅ M7 — Deposits, discounts & cost per member

| Area | Delivered |
|---|---|
| Deposits | An expense paid entirely for someone else can be marked **This was a deposit** (expense editor). It becomes a settlement row (`kind = 'deposit'`, `source_expense_id`): balances don't move, and it stops counting as spending. Tap it in the timeline, then **Change back to an expense**, to undo it |
| Discounts & refunds | "Discount or refund" in the editor: who got the money back, and optionally which bills it was off (shared in proportion to them). Stored as an expense with a negative amount, so every total and balance corrects itself |
| Sync | Deposit ids are derived from the expense id, so two members marking the same expense offline merge into one deposit. Known limit: if one phone edits the expense offline after another marked it, last-writer-wins can bring the expense back next to its deposit; undoing the deposit fixes it |
| Summary | "Cost per member": total cost (share of expenses, whoever paid), paid, deposits given/received and what came from their own pocket; shareable as a picture on a drawn background or your own photo, or as text |
| CSV import | Optional `type` column (`expense` / `deposit` / `discount`); names match regardless of case and spacing; an entry since marked as a deposit isn't imported again |

## ✅ M8 — Sync ready to switch on

| Area | Delivered |
|---|---|
| Setup | One file to paste (`supabase/setup.sql`) and a step-by-step guide ([11-supabase-setup.md](11-supabase-setup.md)); CI bundles the two public values and refuses a secret key |
| Joining | *Join with an invite* takes the pasted message, for chat apps that don't make `hisaab://` links tappable; sign-in codes of 6 to 10 digits |
| Account deletion | In the app and by a [web page](delete-account.md); shared bills stay for friends |
| Fixes | Balances are right straight after joining from an invite (before, only after a restart); explicit database privileges |

Not yet tested against a hosted Supabase project (only real Postgres with the same migrations and rules).

## ✅ M9 — Three looks, and news from friends

| Area | Delivered |
|---|---|
| Looks | **Bahi khata** (red cloth, stitching, ruled ledger), **Station board** (sign yellow, bills along a route, seats) and **Faces** (a colour per person, illustrated trips), each in light and dark. Chosen in onboarding, from a card on Home, or in *Settings → Look*; stays on the phone. Later four quiet ones: **Silent**, **Minimal**, **Professional** and **Classic**. How it's built: [13-looks.md](13-looks.md) |
| Icons & type | Line icons (Phosphor) instead of emoji for the app's own controls, categories and groups; Rozha One + Mukta, Anek Latin and Familjen Grotesk, trimmed and embedded |
| Tutorial & guide | *Settings → Tutorial* and the end of onboarding: a practice trip with made-up friends, on the app's real arithmetic, that saves nothing (`src/features/tutorial`). [User guide](user-guide.md) with pictures, linked in Settings |
| Group page | Bills come first, the add button stays in reach, and your own balances sit on top |
| Notifications | "Asha added “Dinner” · ₹2,640. Your share ₹880." when a friend changes a shared group: through the background sync, or at once with push ([12-push-setup.md](12-push-setup.md)) |

## ✅ M10 — Invites that say whose they are

| Area | Delivered |
|---|---|
| Personal invites | The message and the join screen name the person the invite is for, and the group, before anyone joins |
| Group link | One link for the whole group: each friend picks their own name. 7 days, switched off by any member |
| Never merge two people | The server refuses a claim by someone who is already in the group, or who shares another group or a bill with the invited person. Protects older builds too |

## ✅ M11 — Any date, and a time

| Area | Delivered |
|---|---|
| Date | A calendar in the expense editor, for new and saved expenses: any day, months and years one tap away. No new package |
| Time | `expenses.spent_time`: wall-clock `HH:MM` without a zone, or none. A new expense gets the current time; pick another day and it goes, unless you set it. A payment found in a bank SMS or notification brings its own. Nothing is invented for older or imported expenses or repeating bills |
| Order | Within a day: latest time first, then expenses without a time in the order they were added. The same in the trip's list, search, statement and exports. Totals per day, budgets, insights and exchange rates use the day alone |
| Sync | A phone that doesn't know a time can't erase it: older builds' edits keep it ([07-sync-protocol.md](07-sync-protocol.md)) |
| CSV | A *Time* column in the exports, an optional `time` column in the import (not part of duplicate detection) |

## ✅ M12 — Sorting, and fixing the timeline

| Area | Delivered |
|---|---|
| Sort | Newest, oldest or biggest amount first in a group's list, remembered per group on each phone |
| Fix timeline | Drag expenses and payments into the order they happened, under the right day, or move them with buttons. Fix saves dates and times to match. As few entries as possible change: a set time only when its own entry was moved or no minute is left (`src/domain/fixTimeline.ts`). Amounts, shares and exchange rates are never touched. One entry in the activity log, one notification |
| Time on payments | `settlements.settled_time`, by the same rules as an expense's time. A payment recorded now gets the current time, and the payment screen can change it |
| Gone | Build 31's custom order, which moved entries on screen only. Later builds ignore it (`expense_orders` still syncs, for friends on build 31) |

## Beyond
Itemized receipt splitting (on-device OCR via ML Kit), a home-screen quick-add widget, a web dashboard on the same Supabase backend, and a Splitwise/Splitkaro CSV importer.
