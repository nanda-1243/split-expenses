# Phase 2 — Architecture & Tech Stack

## 1. Stack decision: **Expo (React Native) + TypeScript**

| Criterion | Expo / RN + TS | Flutter + Drift |
|---|---|---|
| Iteration speed | Fast Refresh, OTA updates (`expo-updates`), EAS cloud builds (no Mac needed for iOS) | Hot reload, no first-party OTA |
| Offline DB | `expo-sqlite` (first party, sync + async API, FTS5, live queries) + Drizzle ORM | Drift is excellent |
| UPI intents, share sheet, notifications, print to PDF | All first-party Expo modules | Plugins of mixed quality |
| Same language as backend logic | TS end to end (algorithm shared by app and server/edge functions) | Dart only in the app |
| Hiring and community | Larger | Strong |

**Pick Expo.** Flutter's widget polish is a fair counterpoint, but OTA updates, EAS builds and one language across client and Edge Functions make Expo faster for a small team.

### Concrete libraries
| Concern | Library | Why |
|---|---|---|
| Framework | `expo` SDK 58, `react-native` 0.88, New Architecture | current stable |
| Navigation | `expo-router` (file-based, typed routes) | deep links (`hisaab://group/123`) come for free |
| Local DB | `expo-sqlite` + `drizzle-orm/expo-sqlite` | typed schema, migrations, `useLiveQuery` reactive hooks |
| Client state | `zustand` | tiny; only UI/session state (DB is the real store) |
| Forms / validation | `zod` (M2+) | shared schemas with the server |
| Charts | `victory-native` (Skia) | 60fps, animated, pressable slices for drill-down |
| Lists | `@shopify/flash-list` | long expense histories |
| Dates | `date-fns` | tree-shakeable |
| IDs | UUIDv7 (time-ordered, generated on the client) | offline creation, good B-tree locality |
| Images | `expo-image-picker`, `expo-image-manipulator`, `expo-image` | receipts |
| Export | `expo-print` (PDF), `expo-sharing`, `expo-file-system` | CSV/PDF/JSON |
| Background | `expo-background-task`, `expo-notifications` | recurring bills, reminders |
| Tests | `vitest` + `better-sqlite3` for domain logic and real SQL; `jest-expo` + RNTL for components; Maestro for E2E | |

---

## 2. Offline-first architecture

```
┌──────────────────────────── Device ────────────────────────────┐
│  UI (expo-router screens)                                       │
│    │ reads via useLiveQuery (reactive)     writes via repos     │
│    ▼                                          ▼                 │
│  Repositories (src/db/repo/*) ── domain (src/domain/*, pure TS) │
│    │  every mutation = 1 SQLite transaction:                    │
│    │    upsert row(s) + append activity_log + mark dirty=1      │
│    ▼                                                            │
│  SQLite (hisaab.db) — SOURCE OF TRUTH                           │
│    ▲                                                            │
│  Sync engine (M2): push dirty → RPC, pull by server_seq cursor  │
└────┼────────────────────────────────────────────────────────────┘
     │ HTTPS (only when online; NetInfo + AppState triggers)
┌────▼──────────────── Supabase (free tier or self-hosted) ───────┐
│ Postgres + RLS (group membership)  │ Auth (email OTP / Google)  │
│ RPC sync_push(), view changes_since│ Storage: receipts bucket   │
│ Edge Function: fx-rates cron, push │ Realtime: "group changed"  │
└─────────────────────────────────────────────────────────────────┘
```

### Principles
1. **The local DB is the source of truth.** Writes never wait for the network. Adding an expense takes one SQLite transaction (under 5 ms).
2. **Balances are never stored; they are always derived** from `expense_payers`, `expense_splits` and `settlements`. Editing or deleting an old expense, even one in a settled period, recomputes correctly with no "fix-up" rows. (Postgres has a materialized view only as an optimization for very large groups.)
3. **Money is an integer of minor units** (`amount_minor INTEGER`, paise/cents) plus an ISO currency code. Floats never touch money.
4. **Client-generated UUIDv7 IDs**, so rows created offline never collide.
5. **Soft delete everywhere** (`deleted_at`). Sync propagates deletions as ordinary updates.

### Sync protocol (M2), deliberately simple
Every syncable table carries:
`id uuid PK, created_at, updated_at, deleted_at, rev integer, dirty integer (local only), server_seq bigint (server-assigned)`.

**Aggregate unit = expense.** An expense with its payers and splits is pushed and pulled as one JSON document (`expense` row + `payers[]` + `splits[]`). The children are replaced wholesale on every revision, which removes partial-merge bugs.

**Push.** `select * from <table> where dirty = 1`, batched into `rpc('sync_push', { changes })`. The server:
- checks RLS (the caller is a member of the row's group),
- applies **last-writer-wins by (`rev`, `updated_at`)**; the client increments `rev` on each edit,
- writes the losing version into `activity_log` (nothing is lost; the UI can show "edited concurrently by X"),
- assigns `server_seq = nextval('global_seq')` and returns the accepted ids, which the client marks `dirty = 0`.

**Pull.** `select * from changes_since(:cursor)` (a per-table union ordered by `server_seq`), applied in one transaction. The cursor is stored in `sync_state`.

**Triggers.** App foreground, connectivity regained, after any local write (debounced 2 s), and a Supabase Realtime broadcast on `group:<id>`.

> If sync requirements grow (partial replication, large shared groups), swap in **PowerSync**
> (open edition is self-hostable, and its SQLite client works with Drizzle). The data model above is
> already compatible: UUID PKs, soft deletes, no server-only IDs.

---

## 3. Backend: Supabase (free tier → self-hosted)

| Need | Supabase piece | Free-tier fit |
|---|---|---|
| Auth | Email OTP / magic link, Google, Apple | 50k MAU free. **Avoid phone OTP** (SMS costs money); store phone only for UPI/contact matching |
| Sync | Postgres + RLS + RPC (`plpgsql`) | 500 MB DB is roughly millions of expense rows |
| Receipts | Storage bucket `receipts/<group_id>/<expense_id>.jpg`, RLS-protected | 1 GB; compress to about 150 KB per receipt for roughly 6–7k receipts |
| FX rates | Edge Function cron that fetches frankfurter.app daily into `fx_rates` | free |
| Push reminders | Edge Function → Expo Push API | free |

**Escape hatch:** the whole backend is SQL migrations plus a few Edge Functions, so `supabase start` / docker-compose self-hosting runs the same code. A FastAPI + Postgres alternative only needs re-implementing `sync_push` / `changes_since`, which are two endpoints.

## 4. Security and privacy
- RLS: a row is visible if `group_id IN (select group_id from group_members where user_id = auth.uid() and deleted_at is null)`. Personal expenses (`group_id is null`) are visible only if `created_by = auth.uid()`.
- No analytics SDKs and no third-party trackers. Crash reporting is opt-in (Sentry self-hosted or none).
- **App lock (M4, opt-in):** *Privacy & security → Lock Hisaab* asks for biometrics or the phone's own PIN/pattern/password (`expo-local-authentication`, device fallback always allowed) on cold start and after a chosen timeout. On cold start the navigator isn't mounted until the first unlock. On resume, an opaque lock screen covers the still-mounted navigator, which is hidden from screen readers. If the phone loses every way to authenticate (`not_enrolled`, `passcode_not_set`, `not_available`), the lock switches itself off with a visible notice rather than locking the owner out. Anyone able to remove the phone's screen lock already controls the phone.
- **Hide in recent apps (M4, on by default with the lock):** `expo-screen-capture` sets `FLAG_SECURE` on Android (blank app-switcher preview, no screenshots or recordings); on iOS it blocks recording and blurs the app-switcher snapshot. An in-app privacy cover is also shown whenever the app is inactive or backgrounded.
- **Encryption at rest: why the DB isn't SQLCipher-encrypted in this release.**
  - Android (file-based encryption, mandatory since Android 10) and iOS (Data Protection) already encrypt the app sandbox at rest with keys tied to the device unlock. Other apps can't read the file, and a powered-off or locked phone doesn't expose it.
  - SQLCipher would add protection mainly against someone holding an *unlocked*, rooted or forensically imaged phone. It isn't free:
    1. **Key management:** a random 256-bit key must be generated and kept in the Keystore/Keychain via `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`). Losing that key means losing the data, for example after an OS restore without a Keychain backup.
    2. **One-time migration:** every existing plaintext DB needs a re-encryption (`ATTACH … KEY …; SELECT sqlcipher_export(…)`, swap the files). A crash mid-way must not lose data, and that can't be shown safely without testing on real devices.
    3. **Overhead:** about 5–15% I/O cost and a larger binary.
  - **Plan to enable it (follow-up):**
    1. Set `["expo-sqlite", { "useSQLCipher": true }]` in `app.json`.
    2. On first launch of that build, create the key with `expo-crypto` `getRandomBytes(32)` and store it in SecureStore.
    3. Open the DB and run `PRAGMA key = "x'<hex>'"` before any other statement (in `src/db/client.ts`, before migrations).
    4. For existing installs, open the plaintext file, `ATTACH` an encrypted copy with the key, `sqlcipher_export`, verify the row counts per table, then atomically rename it over the original. Keep the plaintext file until the next successful launch, then delete it.
    5. Add a device test matrix (Android 10/14, iOS 17) for upgrade, crash-during-migration, and restore-from-backup before shipping.
