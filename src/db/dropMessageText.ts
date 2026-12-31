/**
 * Until version 11 a draft kept the words of its message (drafts.raw_text). What the app still needs of
 * them is written down in payload_json before migration 12 removes the column. Works on plain rows,
 * because the schema no longer has it.
 */
import { sql } from 'drizzle-orm';
import { textNotes } from '../domain/sms';
import type { AppDB } from './types';

export function keepWhatMessagesSaid(db: Pick<AppDB, 'all' | 'run'>): void {
  const rows = db.all<{ id: string; source: string; direction: 'debit' | 'credit'; words: string | null; payload: string | null }>(sql`
    SELECT id, source, direction, raw_text AS words, payload_json AS payload FROM drafts
    WHERE raw_text IS NOT NULL OR instr(payload_json, '"subject"') > 0`);
  for (const r of rows) {
    let had: Record<string, unknown> = {};
    try {
      const v = JSON.parse(r.payload ?? 'null') as unknown;
      if (v && typeof v === 'object') had = v as Record<string, unknown>;
    } catch {
      // Not ours to read: only the words go.
      continue;
    }
    // The subject line of a shared mail is its words too. An order says nothing about a UPI payment.
    const { subject: _words, ...rest } = had;
    const isOrder = r.source === 'share' && rest.kind !== 'payment';
    const next = { ...rest, ...(r.words && !isOrder ? textNotes(r.words, r.direction) : {}) };
    db.run(sql`UPDATE drafts SET payload_json = ${Object.keys(next).length ? JSON.stringify(next) : null} WHERE id = ${r.id}`);
  }
}
