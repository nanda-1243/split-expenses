# Phase 1 — Product Research & Feature Spec

Working name: **Hisaab**, an open, free, offline-first expense tracker and bill splitter.
Guiding rule: **every feature is free. No paywalls, no ads, no subscriptions, and you can export or delete all your data at any time.**

---

## 1. Competitive analysis

> Paywall details change often. The Splitwise items below come from 2025–26 App Store listings and reviews.
> Splitkaro does not publish a feature-by-feature list of what Premium includes. Its listing says only
> "free with optional paid subscriptions" (trial, monthly, quarterly or annual). The Splitkaro column
> therefore combines your own experience (analytics and summaries locked) with the public listing.

| Capability | Splitwise | Splitkaro | Tricount | **Hisaab** |
|---|---|---|---|---|
| Groups and 1:1 expenses | Free | Free | Free | Free |
| Unequal splits (exact, %, shares) | Free | Free | Free | Free |
| Debt simplification | Free | Free | Free | Free |
| Unlimited expenses per day | **Pro**: free tier capped at about 3–4 new expenses/day | Free | Free | Free |
| Charts and spending by category | **Pro** | **Premium** (as you experienced) | Basic | **Free** |
| Spending summaries and insights | **Pro** | **Premium** (as you experienced) | Basic | **Free** |
| Currency conversion | **Pro** (multiple currencies allowed on free, conversion is not) | Limited | Free | **Free** |
| Receipt scanning and itemization | **Pro** | n/a | Photos | Photos free; OCR itemize in M4 |
| Expense search | **Pro** | Free | Free | **Free** (FTS5) |
| Transaction import | **Pro** | n/a | n/a | **Free** (CSV, SMS parse) |
| Ads | Free tier has ads | Some | No | **Never** |
| UPI settle-up | No | Yes | No | **Yes** (deep link, zero fee) |
| Works fully offline | Partial | Partial | Yes | **Yes**: local DB is the source of truth |
| Data export | CSV | Limited | CSV/XLS | **CSV + PDF + full JSON backup** |

### What they do well (keep these)
- **Splitwise:** the "you owe / you are owed" mental model, the friend-centric balance list, a reliable simplification toggle, and the activity feed.
- **Splitkaro:** India-first ergonomics: INR formatting, UPI settle-up, and a fast add-expense flow.
- **Tricount:** a frictionless trip model where people join by link and no account is needed, plus good multi-currency trips.

### What they get wrong (our wedge)
1. **Your own spending insights sit behind a paywall.** Analytics are cheap to compute (a few SQL `GROUP BY`s), so we compute them locally and for free.
2. **Entry is rate-limited** (Splitwise's daily cap).
3. **Data is held hostage.** We give a one-tap full export (JSON) plus restore, and an optional self-hosted backend.
4. **Personal and shared spending are split across apps.** We keep a single ledger, so "my spending" means my *share* of group bills plus my personal expenses.

---

## 2. Feature set

Priority: **P0** = MVP (M1), **P1** = M2–M3, **P2** = M4 and later.

### 2.1 Expenses and group splitting
| Feature | Priority | Notes |
|---|---|---|
| Groups with type (`trip`, `home`, `couple`, `event`, `other`) | P0 | Type sets default category set and icon |
| Members as **placeholder people** (name + optional phone/UPI) | P0 | Works with no accounts; members are claimed later on sign-in (M2) |
| 1:1 (non-group) shared expenses | P0 | Implemented as an implicit 2-person "direct" group, so all logic stays in one code path |
| Split types: **equal, exact, percent, shares, adjustment (+/-)** | P0 | All amounts are stored as integer minor units (paise). Remainders are assigned deterministically, so totals always reconcile |
| **Multiple payers** | P0 | `expense_payers` table; payers' amounts must equal the total |
| Equal split among a subset of members | P0 | e.g. "only 3 of 5 had drinks" |
| Notes, date, category, currency per expense | P0 | |
| Edit and delete with **soft delete + audit log** | P0 | Balances are always *derived*, so editing an old expense simply recomputes |
| Itemized split (line items with per-item participants) | P2 | |

### 2.2 Smart debt simplification
- Per-group toggle (default **on**). This is greedy max-heap matching of net balances and yields at most `n−1` transfers. The algorithm is in Phase 3.
- Simplification is **per currency**: we never silently convert. Converting to one currency is an optional per-group setting.
- A "Settle up" from the suggestions list creates a `settlement` record, which is an ordinary ledger row.

### 2.3 Analytics and summaries (core priority, always free)
All computed **on-device** with SQL over the local DB, so they work offline:
- **Period overview:** this month / last month / custom range / yearly, with totals and the delta vs the previous period.
- **"My spend" vs "I paid":** your share of all expenses (true consumption) vs the cash you fronted. The difference is your net lending.
- **Category breakdown:** donut chart, plus a per-category bar chart for each month, with drill-down to the expense list.
- **Net cashflow trend:** a monthly line of (paid + settlements sent) − (share + settlements received).
- **Top merchants/payees** (normalized `merchant` field) and **top categories**.
- **Per-group summary:** total group spend, per-member consumption, and who fronts the most.
- **Day-of-week / time heatmap** (P2).
- **Exports:** CSV (expenses, splits, settlements), PDF monthly statement (`expo-print`), full JSON backup.

### 2.4 Personal expense tracking
- An expense with no group and a single participant (you). It goes in the same table and the same analytics.
- Optional monthly budgets per category with progress bars (P1).

### 2.5 Convenience and power features
| Feature | Priority | Implementation |
|---|---|---|
| Custom categories (name, emoji/icon, color) | P0 | Seeded defaults; user categories are synced |
| Recurring bills (rent, Netflix, Wi-Fi) | P1 | `recurring_rules` with an RRULE-lite (`freq`, `interval`, `by_month_day`). Materialized on app open and by a background task (`expo-background-task`) |
| Multi-currency with exchange rates | P1 | The expense stores the original currency **and** a snapshotted `fx_rate_to_base`. Rates come from a free source ([frankfurter.app](https://frankfurter.app), ECB data, no key) and are cached locally |
| Receipt photo attachments | P1 | `expo-image-picker` → compressed with `expo-image-manipulator` → stored locally and uploaded to Supabase Storage on sync |
| Settle-up reminders | P1 | Local notifications (`expo-notifications`); "Nudge" sends a share-sheet message with the UPI link |
| Activity / audit log | P0 (local), P1 (synced) | Append-only `activity_log` with before/after JSON |
| Search | P1 | SQLite FTS5 over description, notes and merchant |
| Biometric app lock | P2 | `expo-local-authentication` |
| Home-screen widget (quick add) | P2 | |

### 2.6 India-specific ergonomics
- **INR default, Indian digit grouping** (`₹1,23,456.50`) via `Intl.NumberFormat('en-IN')`.
- **UPI deep-link settle-up**, with no gateway and no fees:
  `upi://pay?pa=<vpa>&pn=<name>&am=<amount>&cu=INR&tn=<note>`.
  The app opens any UPI app (GPay, PhonePe, Paytm, BHIM). Because UPI intents don't reliably return a status to third-party apps, after returning we **ask "Did the payment go through?"** before recording the settlement. This is honest and avoids false positives.
- **SMS / notification auto-logging ideas** (Android only, P2, opt-in):
  - Bank debit SMS follow predictable shapes: `debited by Rs 450.00 ... to VPA swiggy@icici ... UPI Ref 4123...`. A regex set per bank extracts amount, VPA/merchant, date and ref number. A merchant→category map (user-trainable) suggests the category.
  - Read SMS through a small custom Expo module (`READ_SMS` permission). Google Play restricts that permission to default SMS apps and a few exceptions, so the **Play-safe alternative** is a `NotificationListenerService` that reads UPI app and bank notifications (a user-granted special permission). Parsed items land in an **Inbox** for one-tap confirmation and are never auto-committed.
  - iOS: no SMS access. Instead, offer a Shortcuts automation ("When I receive a message containing 'debited' → open `hisaab://inbox/add?text=...`").

### 2.7 Data ownership (non-negotiable)
- Local-first: the app is fully functional with **no account**.
- Export everything (JSON + CSV), import JSON backups, and delete your account with a cascade.
- Backend is optional and swappable: Supabase cloud free tier **or** self-hosted Supabase or Postgres.
