# Phase 3 — Database Schema & Core Logic

| Artifact | File | Verified by |
|---|---|---|
| Local schema (SQLite, Drizzle) | `src/db/schema.ts` → `src/db/migrations-sql/0000_init.sql` | `test/db.test.ts` (runs on real SQLite) |
| Server schema + RLS + sync RPC | `supabase/migrations/20261217000000_init.sql` | `scripts/pg-smoke-test.sh` (runs on real Postgres) |
| Server analytics functions | `supabase/migrations/20261217000100_analytics.sql` | same smoke test |
| Split math | `src/domain/splits.ts`, `src/domain/money.ts` | `test/splits.test.ts`, `test/money.test.ts` |
| Balances + debt simplification | `src/domain/balances.ts`, `src/domain/simplify.ts` | `test/balances.test.ts`, `test/simplify.test.ts` (property tests vs brute force) |
| On-device analytics queries | `src/db/queries/analytics.ts` | `test/db.test.ts` |

## 1. Entity-relationship overview

```
profiles (1:1 auth.users)
people ─────────────┐ user_id → auth.users (nullable: placeholder people)
  │                 │
  ├─< group_members >── groups (type: trip|home|couple|event|other|direct)
  │                         │
  ├─< expense_payers >──┐   │ group_id (NULL = personal expense)
  ├─< expense_splits >──┤   │
  │                     expenses ── categories
  │                         └── recurring_rules
  ├─< settlements (from_person_id, to_person_id, group_id)
  └─< activity_log (actor_person_id; append-only)
fx_rates (base, quote, as_of)        settings (device-local only)
```

Key modelling decisions:

| Decision | Why |
|---|---|
| **`people` ≠ users** | You can split with Mom without her installing anything. When she signs up, her placeholder row gets `user_id`, and `my_person_ids()` returns all rows she has claimed. |
| **1:1 expenses = `direct` group of 2** | One code path for balances, settle-up, sync and RLS. The UI hides direct groups in the Groups list and shows them as "Friends". |
| **Personal expense = `group_id NULL`**, payer = split = me | The same table and the same analytics, so "my spending" is a single `SUM`. |
| **Money is `bigint` minor units** | No float drift. `fx_rate_to_base` is a *snapshot* (numeric) used only for analytics. |
| **Payers and splits are separate tables** | Multiple payers are first-class. A deferred constraint trigger enforces `Σpayers = Σsplits = amount`. |
| **`input_value` on splits** | Re-opening the editor shows the original "50%" or "2 shares", not just the computed paise. |
| **Balances are never stored** | Every view derives them from the ledger, which is what makes edits and deletes safe (below). |

## 2. Edge cases

| Case | Handling |
|---|---|
| **Editing an expense that was already settled** | Allowed. Settlements are standalone ledger rows ("Ravi paid me ₹2,000"), not linked to expenses, so the balance just re-derives. Editing ₹9,000 → ₹9,300 re-opens ₹100 per person. The UI warns: *"This expense is older than a settle-up; editing will change balances."* Covered by the test `full flow ... edit settled expense`. |
| **Deleting a settled expense** | Soft delete (`deleted_at`). The settlement now over-pays, so the debt flips direction, which is the correct accounting outcome. Undo is `restoreExpense`. |
| **Multiple payers** | `expense_payers` holds N rows. For the *pairwise* view, each expense nets `paid − share` per person, then debtors are matched to creditors **proportionally to remaining capacity**, so both sides conserve exactly. The test `property: ... reconcile` runs 300 random multi-payer ledgers. |
| **Rounding** (₹100 ÷ 3) | Largest-remainder allocation with participants **sorted by id**, so every device produces identical paise. Σ always equals the total. |
| **Soft deletes everywhere** | Sync propagates them as normal updates. Children of an expense are replaced wholesale per revision (the aggregate is the sync unit). |
| **Audit history** | Every mutation writes `activity_log` in the **same transaction**, with full `before_json`/`after_json`. The server log is append-only (no UPDATE/DELETE policies). Losing concurrent edits are logged too, never silently dropped. |
| **Concurrent offline edits** | LWW on `(rev, updated_at)` per expense aggregate, implemented in `sync_upsert_expense`. |
| **Member leaves group** | `group_members.deleted_at` is set. Their historical splits remain, and the UI blocks leaving while their balance ≠ 0. |
| **Multi-currency group** | Balances and simplification run **per currency**, never silently converted. Optional "settle in INR" uses the latest `fx_rates` (M3). |
| **Corrupt ledger** | `simplify` throws if balances don't sum to zero, and the server trigger makes that state impossible. |

## 3. Debt simplification algorithm

Full source with comments: `src/domain/simplify.ts`. Summary:

1. **Reduce to net balances.** `net(p) = paid − owed + sent − received` (`balances.ts`, O(E·k)).
2. **Exact minimum (n ≤ 16 non-zero people).** The minimum number of transfers equals `n − (max number of disjoint zero-sum subsets)`, since a zero-sum subset of size m settles in exactly m−1 transfers. A bitmask DP computes it:
   ```
   sums[mask] = Σ balances in mask
   dp[mask]   = max_{i∈mask} dp[mask \ {i}] + (sums[mask] == 0 ? 1 : 0)
   ```
   **O(2ⁿ · n) time, O(2ⁿ) memory**. For n = 16 that is about 1M ops (<10 ms on a phone). We reconstruct the subsets by walking the DP path, then settle each subset greedily.
3. **Greedy fallback (n > 16).** Two max-heaps (creditors, debtors); match the largest with the largest and transfer `min(c, d)`. Each step zeroes at least one person, giving **≤ n−1 transfers in O(n log n)**.
4. **Deterministic**: ties are broken by `personId`, so every member's phone shows the same suggestions.

Example where greedy loses: balances `{a:+4, b:+3, c:+3, d:−6, e:−2, f:−2}`. Greedy needs **5** transfers, while the exact search finds `{a,e,f}` and `{b,c,d}` and needs **4**. This is checked in the tests, along with 400 random cases against a brute-force oracle.

## 4. Analytics queries

On-device versions (SQLite): `src/db/queries/analytics.ts`. Server versions (Postgres, RLS-scoped): `supabase/migrations/20261217000100_analytics.sql`.

**Definitions (for person `me`, base currency, using the historical fx snapshot):**

| Metric | Formula |
|---|---|
| `my_share` (true spending) | Σ my `expense_splits.amount_minor × fx` |
| `personal_share` / `shared_share` | `my_share` partitioned by `group_id IS NULL` |
| `i_paid` | Σ my `expense_payers.amount_minor × fx` |
| `cash_outflow` | `i_paid + settlements_sent − settlements_recv` |
| Net lending in period | `cash_outflow − my_share` |

Core query (SQLite), the period summary:

```sql
WITH my_splits AS (
  SELECT e.group_id, ROUND(s.amount_minor * e.fx_rate_to_base) AS amt
  FROM expenses e JOIN expense_splits s ON s.expense_id = e.id
  WHERE e.deleted_at IS NULL AND s.person_id = :me
    AND e.spent_on BETWEEN :from AND :to
), my_paid AS (
  SELECT ROUND(p.amount_minor * e.fx_rate_to_base) AS amt
  FROM expenses e JOIN expense_payers p ON p.expense_id = e.id
  WHERE e.deleted_at IS NULL AND p.person_id = :me
    AND e.spent_on BETWEEN :from AND :to
), my_settle AS (
  SELECT SUM(CASE WHEN from_person_id = :me THEN ROUND(amount_minor*fx_rate_to_base) ELSE 0 END) AS sent,
         SUM(CASE WHEN to_person_id   = :me THEN ROUND(amount_minor*fx_rate_to_base) ELSE 0 END) AS recv
  FROM settlements
  WHERE deleted_at IS NULL AND settled_on BETWEEN :from AND :to
    AND (from_person_id = :me OR to_person_id = :me)
)
SELECT COALESCE((SELECT SUM(amt) FROM my_splits),0) AS my_share,
       COALESCE((SELECT SUM(amt) FROM my_splits WHERE group_id IS NULL),0) AS personal_share,
       COALESCE((SELECT SUM(amt) FROM my_paid),0) AS i_paid,
       COALESCE((SELECT sent FROM my_settle),0) AS settlements_sent,
       COALESCE((SELECT recv FROM my_settle),0) AS settlements_recv;
```

Category breakdown (donut):
```sql
SELECT c.id, c.name, c.icon, c.color,
       SUM(ROUND(s.amount_minor * e.fx_rate_to_base)) AS total, COUNT(*) AS count
FROM expenses e
JOIN expense_splits s ON s.expense_id = e.id AND s.person_id = :me
JOIN categories c ON c.id = e.category_id
WHERE e.deleted_at IS NULL AND e.spent_on BETWEEN :from AND :to
GROUP BY c.id ORDER BY total DESC;
```

Also implemented: `monthlyTrend` (UNION ALL of shares/payments/settlements grouped by `substr(spent_on,1,7)`, gap-filled), `topMerchants` (grouped on `LOWER(TRIM(COALESCE(merchant, description)))`), `categoryByMonth` (stacked bars), `groupMemberSummary` (paid vs consumed per member), and `dailySpend` (heatmap).

**Performance:** each query is a single pass over date-indexed rows with no N+1 lookups. M3 includes a benchmark seeding 50k expenses on a low-end Android device. If any query exceeds 100 ms there, the fallback is a trigger-maintained `monthly_rollup` table.

## 5. Sync contract (implemented server-side, client in M2)

- `sync_upsert_expense(doc jsonb)` → `{status: 'applied'|'stale', server_seq}`
- `expenses_since(cursor bigint, max_rows int)` → aggregates ordered by `server_seq`
- The same pattern (simple row upsert + `*_since`) applies to people, groups, members, settlements and activity.
