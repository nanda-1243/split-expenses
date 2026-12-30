# Phase 6 — Feature parity with Splitkaro (from reference screenshots)

Each feature in the reference screenshots (Dec 2026 build) is mapped to Hisaab's plan. **Everything we build is free.** We take the features, not the look: Hisaab keeps its own visual design, names and illustrations.

| Splitkaro feature (screen) | Splitkaro tier | Hisaab status |
|---|---|---|
| Home stat cards: month's spend, month's income, overall you get, today's spend | partly free | **M1.5**: Home stat row + **income tracking** (new `incomes` table, Add Income) |
| Quick actions: From SMS, Import orders, Recurring bills, Personal groups, Scan bill | mixed / premium | **M1.5**: SMS/UPI text → drafts, Recurring, Personal, Search. Scan bill: M4 (on-device ML Kit OCR) |
| Groups list: type filters (Home/Trip/Couple/Personal), "X pays you ₹" preview lines | free | **M1.5** |
| Group › Expense tab: search ("paid by Asha this month"), filters, lent/borrowed/not involved | **search = premium** | **M1.5**: free natural-language-ish search (`paid by`, `this month`, `>500`, category words, free text) |
| Group › Summary: group total and your share (all time / by month), day-wise totals (trip days / all time / custom) | **premium (locked)** | **M1.5**: free |
| Group › Summary: Your spending A/B/C/D (paid, share, settlements paid/received) and final balance | **premium (locked)** | **M1.5**: free, for you **and every other member** ("Others' spending") |
| Group › Summary: category-wise donut + expenses per category | **premium (locked)** | **M1.5**: free, with drill-down |
| Group › Balance: net balance, "X will pay Y", Remind, Settle Up, Others' balances, simplify + "how it works" | free | **M1.5**: adds Remind (share text + UPI link), Others' balances and an explanation |
| Group › Actions: trip guide / checklist, trip dates | free | **M1.5**: trip dates + computed trip checklist |
| Group settings: rename, add/remove members, export CSV, custom categories, simplify, archive, delete (must be settled) | **export = premium** | **M1.5**: all free, including CSV export |
| Admin roles (make admin, settle others', delete settlements) | premium admins | **M2**: roles only matter once groups are shared across accounts. `group_members.role` already exists |
| Chat, Pool (group kitty) | free | **M2** (chat needs sync). Pool can be modelled as a "pool" person: contributions are settlements, pool-paid expenses use it as payer |
| Global Balances: Total / Will pay / Will get / Settled, Remind, Settle Up, + per friend | free | **M1.5**: `/balances` screen |
| Analytics: true spending, daily trend, category donut, monthly trend with average, vs last month / vs 6-month average, spending forecast, money flow | **"4 of 5 free insights", then premium** | **M1.5**: all free and unlimited |
| Bills › Drafts from SMS, statements, scans; Recurring; All expenses | **SMS & scans = premium** | **M1.5**: Drafts inbox fed by pasted bank/UPI SMS (Indian bank formats parsed on-device), recurring bills (auto-add **or** remind-to-confirm), user **rules** (auto-categorize / auto-assign a group). Android auto-read via NotificationListener in M4. Statement CSV import in M3; the GPay/PhonePe PDF importer comes later |
| Swiggy / Zepto / Blinkit / Zomato auto-fetch | premium | **Not planned as account login.** These services have no public order API, and holding a user's session tokens for them would be a security and ToS risk. Their order SMS/emails flow through the same paste/notification parser, and rules auto-categorize them |
| Rewards hub, "Invite & earn", premium upsells | — | **Never.** No ads, no gamified upsells |

## M1.5 build split
- **Bills & automation:** SMS parser, drafts inbox, rules, recurring engine (auto/remind), expense editor "Repeat" + prefill from draft.
- **Groups & balances:** group tabs (Expenses / Balances / Summary / Settings), group statement queries, trip dates + checklist, remove member, delete group, group CSV export, Groups filters + preview lines, global Balances screen, reminders.
- **Money & insights:** incomes, Insights v2 (SVG donut, daily bars, 6-month line with average, comparisons, forecast, money flow, drill-down), search, Home redesign, settings with custom categories and full CSV export.
