/**
 * Report a message: always recorded on this device; when sync is on and you're signed in, the
 * report also goes to the server's `message_reports` table (insert-only for group members,
 * readable only with the service role: the owner reviews them in the Supabase dashboard).
 */
import { getMessage, recordReport, type LocalReport, type ReportReason } from '../../db/repo/messages';
import type { AppDB } from '../../db/types';
import { getSupabase } from '../../lib/supabase';
import { getSessionUser } from '../../sync/auth';

export async function reportMessage(db: AppDB, messageId: string, reason: ReportReason, note: string | null): Promise<LocalReport> {
  let sent = false;
  const client = getSupabase();
  const m = getMessage(db, messageId);
  if (client && getSessionUser() && m && m.serverSeq !== null) {
    try {
      const { error } = await client.from('message_reports').insert({ message_id: messageId, group_id: m.groupId, reason, note: note?.trim() || null });
      sent = !error;
    } catch {
      sent = false; // offline: the local record still stands
    }
  }
  return recordReport(db, messageId, reason, note, sent);
}
