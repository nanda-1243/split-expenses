# M6 — Group chat & expense comments

Each group has a chat. A message can also be a **comment on an expense**, so "why was dinner ₹4,200?" sits next to the bill it's about. Chat is built on the existing sync. There's no separate messaging server, and nothing works differently offline.

## What users see

| Where | What |
|---|---|
| Group → **Chat** tab | Every message and expense comment in the group, newest at the bottom, 50 at a time (*Load earlier messages*). Comments are labelled `💬 <expense>`. Tap a message to edit or delete it (yours) or to report or block (someone else's). |
| Expense (edit) → **Comments** | That expense's comments. *Add a comment* opens the group chat with the expense attached to the composer (`/group/<id>?tab=chat&expense=<eid>`). |
| Groups list | `💬 3` unread chip per group (tap → chat); unread total as the Groups tab badge |
| Settings → Privacy & security → **Blocked people** | Unblock |
| Settings → Notifications → **Group messages** | On by default |
| Chat banner | Shown until someone else can receive messages: *"Chat reaches your friends once sync is on and they've joined this group from an invite"* (link to Account & sync) or *"Nobody else in this group has joined from an invite yet"*. |

## Data model

`messages` (local SQLite migration `0006_m6_messages`, server `supabase/migrations/20261227000000_messages.sql`):

| Column | Notes |
|---|---|
| `id` | uuid v7 |
| `group_id` | required. There is no chat for personal expenses. |
| `expense_id` | null for chat. Otherwise the expense it comments on. A **soft reference** (no FK), because a comment can arrive before its expense. |
| `author_person_id` | the writer's person id. Resolved through person aliases on push, and repointed when an invite merges identities. |
| `body` | 1–2000 characters after trimming. `''` once deleted. |
| `edited_at` | set by an edit |
| sync columns | `created_at, updated_at, deleted_at, rev, dirty, server_seq` (+ server `owner_user_id`, `server_txid`) |

It's a normal **row table** in `ROW_TABLES` (`src/sync/protocol.ts`), last in push order, and in `sync_row_tables()` on the server. Edits use the usual LWW on `(rev, updated_at)`.

**Device-local settings (never synced):** `chat_last_read:<group>` (read mark), `chat_blocked` (JSON person ids), `chat_reports` (what you reported), `chat_rules_accepted`, `chat_notified_seq` (notification watermark). *Erase local data* clears all `chat_%` keys.

## Rules, enforced twice

| Rule | Client (`src/db/repo/messages.ts`) | Server |
|---|---|---|
| Only group members read | n/a (local data is yours) | RLS `messages_read`: `is_group_member(group_id)` |
| You post only as yourself | `sendMessage` uses the self person | RLS `messages_insert`: `author_person_id in my_person_ids()`, `owner_user_id = auth.uid()` |
| Only the author edits/deletes | `editMessage`/`deleteMessage` throw `NOT_AUTHOR` | trigger `tg_guard_message` raises 42501 when `old.owner_user_id <> auth.uid()`. The UPDATE policy lets members reach the row so a stranger's edit is **rejected**, not silently ignored |
| Group, expense, author and time never change | n/a | `tg_guard_message` |
| Delete = soft delete with empty body; never restored | `deleteMessage` clears the body | check `messages_body_check`, plus the guard. There is no DELETE policy. |
| Length 1–2000 | `normalizeBody` | check `messages_body_check` |

A tampered client that edits someone else's message gets `rejected` from `sync_push`. The engine's usual *refused edit* path restores the server copy on that phone (tested on FakeTransport and real Postgres).

## Delivery and notifications

- **Offline queue:** sending writes a dirty local row. `syncNow()` runs right away, and the regular sync loop retries later.
- **Realtime (optional):** while a chat is open and you're signed in, `useChatRealtime` subscribes to Supabase Realtime `postgres_changes` on `messages` filtered by `group_id`. Each event (debounced 400 ms) just runs `syncNow()`. The protocol stays the only source of truth, so a dropped socket only delays delivery to the next sync. The migration adds `messages` to the `supabase_realtime` publication when that publication exists. Realtime applies the SELECT policy to each subscriber.
- **Local notifications:** after any sync, `collectMessageNotices` (`src/features/chat/notify.ts`) raises one *"New message in Goa"* per group on the **Group messages** Android channel. It never notifies about your own, deleted, blocked or read messages, or the chat on screen. In quiet hours it waits. A `server_seq` watermark means each message notifies at most once, and the first run never floods. Tapping opens `/group/<id>?tab=chat`.

### Known limitation: no push (follow-up)

Hisaab has no push server, so a phone learns about a new message only when it syncs: on open, on returning to the foreground, or while the chat is open (Realtime). A closed app is **not** woken for messages. The daily background task does no network sync.

To add push later:
1. Add `expo-notifications` push tokens (FCM on Android) and a `device_tokens` table (user_id, token, platform, updated_at; RLS owner-only).
2. Add a Supabase **Database Webhook** or `pg_net` trigger on `messages` insert that calls an Edge Function.
3. The Edge Function looks up the group's members (minus the author, minus anyone who blocked the author, which needs `chat_blocked` mirrored to the server) and sends FCM via the HTTP v1 API, using a service account stored as an Edge Function secret.
4. Keep the payload contentless ("New message in Goa") and let the app sync to read it. Message text then never passes through Google.
5. Update the privacy policy and Data safety form: device push tokens become *Device or other IDs*, shared with Google (FCM).

## Moderation (Google Play user-generated-content policy)

- **Rules:** shown once, before the first message from a phone (`ChatRules` → `chat_rules_accepted`). Full text in [chat-rules.md](chat-rules.md).
- **Report:** tap a message → *Report message* → reason (spam / abusive / something else) + optional note. It's always recorded on the phone. When you're signed in it's also inserted into `message_reports`, which is **insert-only for members of that group, and readable only with the service role**. The developer reviews reports in the Supabase dashboard (Table editor → `message_reports`). If `DEVELOPER_CONTACT` (`src/features/chat/contact.ts`) is set, the sheet also offers *Email the developer*.
- **Block:** hides that person's messages, comments, unread counts and notifications **on this phone only**. They aren't told, and shared expenses are unaffected. Reversible in Privacy & security.
- **Acting on a report:** with the service role, soft-delete the message (`update messages set body = '', deleted_at = now(), rev = rev + 1 where id = …`). The deletion syncs to every member. For repeat abuse, delete the user under Supabase Auth.

## Tests

| Suite | Covers |
|---|---|
| `test/messages.test.ts` | send/edit/delete rules, pagination, unread, blocking, reports, backup + erase, notification planner, time labels |
| `test/support/syncScenarios.ts` → *chat* | two phones: offline sends, comment labels, unread, tampered edit refused and reverted, edit + delete propagate, an outsider sees nothing (FakeTransport **and** real Postgres) |
| `scripts/pg-smoke-test.sh` → **M6** | RLS: impersonation, blank/over-long, non-member read/post/report, non-author edit/delete, group move, restore, hard delete, report privacy, alias repoint |
| `test/sync-mapping.test.ts` | lossless wire round trip including `messages` |
