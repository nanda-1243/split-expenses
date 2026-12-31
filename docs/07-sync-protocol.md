# M2 — Accounts & Sync protocol

Types and RPC names live in `src/sync/protocol.ts`. This document explains the decisions behind them.

## Principles
- **The app never needs an account.** Signed out, it behaves exactly like M1/M1.5. Signing in turns on sync. Signing out keeps every local row.
- **The local SQLite file is the source of truth for the UI.** Sync is a background reconciliation, never a request on the UI path.
- **Sync is driven only by the server.** No peer-to-peer. Supabase Postgres with RLS is the only authority on who may see what.

## What syncs
| Table | Scope | Unit |
|---|---|---|
| people, groups, group_members, settlements, activity_log | shared with group members (RLS `can_access` / `is_group_member`) | row |
| expenses (+ expense_payers, expense_splits) | shared with group members, or owner-only when personal | **aggregate doc**: children replaced wholesale |
| categories | system rows are seeded identically on both sides; custom rows are owner-only, plus read access when a shared expense uses them | row |
| messages (group chat + expense comments) | group members read; only the author edits/deletes (RLS + `tg_guard_message`); see [10-chat.md](10-chat.md) | row |
| expense_orders (build 31's custom order of a group's bills; one row per group, id = the group's id) | shared with group members | row; the newest save wins as a whole |
| incomes, rules, recurring_rules, budgets | owner only | row |
| drafts, settings, fx_rates | **never** (a draft is what was read from a message; its words aren't kept) | n/a |

## Push
1. Select `dirty = 1` rows per table in `ROW_TABLES` order, plus dirty expenses as `ExpenseDoc`s. Batches hold at most 200 items.
2. `sync_push` applies each item in its own savepoint using **last-writer-wins by (rev, updated_at)**:
   - **applied:** the item is written.
   - **stale:** the server copy is newer. It is kept, and the losing version is written to `activity_log`, so nothing is silently lost and the UI can show "edited by someone else at the same time".
   - **rejected:** RLS, a constraint or a foreign key failed.
3. The client clears `dirty` **only when the local `rev` is still the one it sent**. An edit made while the push was in flight stays dirty.
4. **Time of day** (`expenses.spent_time` and `settlements.settled_time`, `HH:MM` or null): the only fields a push may leave out, and the server then keeps the time it has. Builds up to 30 never send an expense's time and builds up to 31 never a payment's, so their edits don't erase a friend's time. Newer builds leave it out when they know of no time, and send null when someone removes it. Locally that is null (nothing known) and `''` (removed here, not sent yet).
5. Rejected rows stay dirty and are counted in `SyncStatus.rejected`. Every later sync retries them.

## Pull
- `sync_pull(cursor, max_rows, tables)` returns rows with `server_seq > cursor`, ordered by `server_seq`.
- **`tables`** is the list of row tables this app knows (`ROW_TABLES`). Builds up to 30 don't send it, and a table they have never heard of stops their sync, so without it the server returns only the tables those builds know. Never add to that default list. **A new synced table** needs three things: a place in `ROW_TABLES` and `sync_row_tables()`, its own grants, and a local migration that sets `sync_cursor` back to 0, because rows saved before a phone was updated lie behind its cursor.
- **Gap safety:** each synced table stores the writing transaction's id (`server_txid`). Pull only returns rows whose `server_txid < pg_snapshot_xmin(pg_current_snapshot())`. A plain sequence cursor can skip a row whose transaction took a lower `server_seq` but committed after a higher one was already read; this filter prevents that. Such a row is returned by a later pull instead.
- Steps on the client, in one SQLite transaction:
  1. Apply aliases (person merges).
  2. Upsert rows with `dirty = 0`. A dirty local row that is newer by (rev, updated_at) is kept and pushed later.
  3. Store `next_cursor`.
  4. Emit one change event.
- **A new column on an old row:** a phone never receives the same row twice, so after an update it wouldn't learn values it had ignored. The local migration that adds the column (`0008_m8_expense_time.sql`, `0010_settlement_time.sql`) deletes the cursor, and the next sync reads everything once more.
- A category another user created (`owner_user_id ≠ me`, not system) is stored with `external = 1`. It is shown on the expenses that use it, never offered in pickers, and never pushed.

## Build 31's custom order
- `expense_orders.entry_ids` lists expense and payment ids from top to bottom, as members on build 31 dragged them. Later builds have no such option: they carry the row along and ignore it. Keep the table while build 31 is in use, since it pushes and pulls it.
- "Fix timeline" took its place. It writes ordinary edits: a new `spent_on` and `spent_time`, or `settled_on` and `settled_time`, on the entries that change, each with its own `rev`. LWW applies to each entry, so a fix never undoes a friend's change to another bill. All of it is one row in `activity_log` (`entity_type` group, `entity_id` `<group id>:timeline`), so it's one line in a notification, on older builds too.
- Which sort a phone shows is its own setting (`sort:<group id>`) and never syncs.

## Identity
- **Canonical person:** each account owns exactly one canonical person (`people.user_id = auth.uid()`).
- **`sync_register(self)`** runs on every sign-in:
  - If the account already has a canonical person (for example, signing in on a second phone), the client remaps its local self id to that person everywhere.
  - Otherwise the device's self person becomes canonical.
- **Invites:** two kinds, both `hisaab://join?t=<token>`. The app asks the server which one it is.
  - **One person's invite** (`create_invite`): for a placeholder person ("Asha", added by name). The message names her, and the join screen says "This invite is for Asha" before anything happens.
  - **The group's link** (`create_group_invite`): one message for the group chat. Each friend opens it and picks their own name from the members who haven't joined (`claim_group_invite`).
  - `preview_invite` gives the join screen the group, the sender and the names. It changes nothing and returns no amounts, phone numbers, emails or UPI IDs.
  - When Asha joins, the claim links the placeholder to her account.
  - If she already had a canonical person, it is **merged into the placeholder**: every reference is repointed, a duplicate membership in the same group is soft-deleted, and a `person_aliases` row is written.
  - The placeholder's name (the friend's spelling) wins the merge. If you already had a different name, the join screen asks which one everyone should see (`src/features/profile/selfName.ts`) and syncs it as a normal profile edit. The CSV import asks the same.
  - Every client applies the alias on its next pull, so balances on all phones converge on one identity.
- **Two people are never merged by a link.** A claim is refused, for both kinds, when the account is already a member of that group, or when the two were side by side anywhere else: both in another group, on one bill, or in a settle-up with each other (`are_two_people`). Without this rule a member who opened a friend's invite was merged into that friend and both shares were added up.
- **Limits of the group's link:** it works for 7 days, only for names nobody has joined as, and once per name. If two friends pick the same name, the second is told and picks again. Any member can switch it off (group → *Settings* → *Switch off the group link*), and it stops when the person who shared it leaves the group. Whoever has it can see the members' names, so it belongs in the group's own chat.
- **Somebody isn't on the list:** the sender adds the name under *Members*; the same link then offers it. The link can't add people, so a leaked one can't grow the group.
- **Older builds:** builds up to 30 call `claim_invite` without a preview. Their invites keep working, and the rule above protects them too. They can't use a group link; the server's error names start with `invite_invalid`, so those builds say the link isn't valid, and the message tells people to update.
- **Token storage:** only `sha256(token)` is stored. One person's invite is single-use and expires after 14 days. The invite functions are `SECURITY DEFINER` with their search path pinned and validate everything themselves. The helpers behind them (`link_person` and others) can't be called by clients.
- **Identity can't be forged:** `people.user_id` is set only by `sync_register` and the two claim functions, and a trigger rejects any client write that sets or changes it, or changes `owner_user_id` on any table. Pushes also resolve person ids through `person_aliases`, so a phone that hasn't pulled a merge yet can't bring the old identity back.

## Triggers
- **When the engine runs:** on app foreground, 2 s after any local write (debounced), every 60 s while in the foreground, on "Sync now", and right after sign-in or an invite claim.
- **Overlap and backoff:** runs never overlap; a request during a run schedules exactly one follow-up. Failures back off exponentially (5 s up to 5 min) and are reported in `SyncStatus.lastError`.
- **Realtime:** Supabase Realtime (`group:<id>` broadcast) is a later addition. The 60 s poll plus foreground sync is correct without it.

## Switching accounts
`sync_user_id` records which account this device's data belongs to. Signing in with a *different* account is refused. The user must sign back in as the original account, or explicitly erase local data first. Two people's ledgers are never silently mixed.

## Telling friends about changes
- After a push, `SyncHooks.afterPush(groupIds)` names the shared groups whose activity or chat changed. `reportChanges` passes them to the Edge Function `notify`, which finds the other active members' phones (`push_targets`, service role only) and sends each a silent Firebase message without content.
- The receiving phone runs `syncInBackground()`, then `collectChangeNotices` (`src/features/notifications/changes.ts`) turns new `activity_log` rows by other people into notifications. A `server_seq` watermark, tied to the current self person, makes each change notify once and keeps a joined group's history quiet.
- Without Firebase, the background task does the same sync about every 15 minutes at best. Setup: [12-push-setup.md](12-push-setup.md).

## Deleting an account
- `delete_account()` acts on `auth.uid()` only and runs in one transaction. Personal rows, and groups no other account is in, are deleted. In groups with other accounts, ownership moves to the longest-standing other member, the leaver's `people` row stays as an unclaimed name without contact details, and their messages are soft-deleted with an empty body. Finally the `auth.users` row goes.
- The app removes receipt files first, through the Storage API (`account_receipt_paths()` lists them), then calls `delete_account()`.
- The phone keeps its ledger. `detachAccount` gives the user a new person id and marks every row as not uploaded, so a later sign-in starts clean. An invite to the old group links them back to their old name.

## Who "me" is can change while the app runs
Joining from an invite, or signing in on a second phone, replaces the local self person. `getDb().me` follows `self_person_id` on every `people` or `settings` change; code must not cache it.

## Privileges
`20261229000000_privileges.sql` grants exactly what the app uses, instead of relying on Supabase's defaults. `anon` gets nothing. The database tests add no grants of their own, so a missing one fails there. **A migration that adds a table or a function must grant it explicitly**, and `supabase/setup.sql` must be rebuilt with `node scripts/build-supabase-setup.mjs` (a unit test checks).

## Receipts
- **Capture:** a photo is resized to 1280 px JPEG at quality 0.6 and stored under the app's document directory.
- **Upload:** files upload after a successful push to the private Storage bucket `receipts` at `<group_id>/<expense_id>.jpg`, or `personal-<auth uid>/<expense_id>.jpg` for personal expenses. The bucket policies (`supabase/migrations/20261219000100_storage.sql`) use the same membership checks as the rows: group folders are open to group members, personal folders only to their owner.
- **Pending uploads:** the expense keeps `receipt_uri` (local file) until the upload succeeds. Then `receipt_uri` becomes `sb://receipts/<path>`, which is the server's `receipt_path`.

## Testing
- `e2e/sync-flow.cjs` drives two phones through the real UI against real Postgres: sign-in, invite by paste, balances after joining, a bill each way, account deletion.
- `test/sync-engine.test.ts` runs two SQLite clients against an in-memory `FakeTransport` with the same LWW, alias and seq semantics.
- `test/sync-pg.test.ts` runs two or three SQLite clients against **real Postgres with the real migrations and RLS**, through `PgTransport`. That transport impersonates users with `set local role authenticated` plus `request.jwt.claim.sub`. Scenarios covered:
  - invite and claim, group links, wrong and repeated picks (`test/support/inviteScenarios.ts`);
  - a fixed timeline and payment times, with builds 30 and 31 in the group (`test/support/timelineScenarios.ts`);
  - build 31's custom order (`test/support/orderScenarios.ts`);
  - concurrent offline edits;
  - offline delete;
  - second-device merge;
  - isolation of a third user.

  Without `HISAAB_PG_URL` it skips, so `npm test` stays hermetic. `npm run test:sync` sets up the database and runs it.
