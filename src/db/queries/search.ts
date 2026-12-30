/**
 * Expense search over the local DB. Free and unlimited, since it's just SQLite.
 *
 * Filters (all optional, AND-ed):
 *  - text: every word must appear (case-insensitive) in description, merchant,
 *    notes or group name. LIKE wildcards in user input are escaped.
 *  - payerIds: someone in the list paid a non-zero part (expense_payers)
 *  - categoryIds, date range (spent_on), amount range on the expense total
 * Soft-deleted expenses never match. Newest first.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { ParsedSearch } from '../../domain/search';
import type { ExpenseListItem } from '../repo/expenses';
import { getSelfPersonId } from '../repo/common';
import type { AppDB } from '../types';

export interface SearchResult extends Omit<ExpenseListItem, 'createdAt' | 'fxRateToBase'> {
  merchant: string | null;
  categoryId: string;
  categoryName: string;
}

export type SearchFilters = Pick<ParsedSearch, 'text' | 'payerIds' | 'categoryIds' | 'from' | 'to' | 'minMinor' | 'maxMinor'>;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export function searchExpenses(db: AppDB, q: SearchFilters, opts: { groupId?: string | null; limit?: number } = {}): SearchResult[] {
  const me = getSelfPersonId(db);
  const conds: SQL[] = [sql`e.deleted_at IS NULL`];
  if (opts.groupId) conds.push(sql`e.group_id = ${opts.groupId}`);
  else if (opts.groupId === null) conds.push(sql`e.group_id IS NULL`);

  for (const word of q.text.split(/\s+/).filter(Boolean)) {
    const like = `%${escapeLike(word)}%`;
    conds.push(sql`(e.description LIKE ${like} ESCAPE '\\' OR COALESCE(e.merchant, '') LIKE ${like} ESCAPE '\\'
      OR COALESCE(e.notes, '') LIKE ${like} ESCAPE '\\' OR COALESCE(g.name, '') LIKE ${like} ESCAPE '\\')`);
  }
  if (q.payerIds.length) {
    conds.push(sql`EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.amount_minor <> 0
      AND p.person_id IN (${sql.join(q.payerIds.map((id) => sql`${id}`), sql`, `)}))`);
  }
  if (q.categoryIds.length) conds.push(sql`e.category_id IN (${sql.join(q.categoryIds.map((id) => sql`${id}`), sql`, `)})`);
  if (q.from) conds.push(sql`e.spent_on >= ${q.from}`);
  if (q.to) conds.push(sql`e.spent_on <= ${q.to}`);
  if (q.minMinor !== null) conds.push(sql`ABS(e.amount_minor) >= ${q.minMinor}`);
  if (q.maxMinor !== null) conds.push(sql`ABS(e.amount_minor) <= ${q.maxMinor}`);

  const rows = db.all<{
    id: string;
    groupId: string | null;
    groupName: string | null;
    description: string;
    merchant: string | null;
    amountMinor: number;
    currency: string;
    spentOn: string;
    spentTime: string | null;
    categoryId: string;
    categoryName: string;
    categoryIcon: string;
    categoryColor: string;
    myPaid: number;
    myShare: number;
    payerIds: string | null;
  }>(sql`
    SELECT e.id, e.group_id AS groupId, g.name AS groupName, e.description, e.merchant,
           e.amount_minor AS amountMinor, e.currency, e.spent_on AS spentOn, NULLIF(e.spent_time, '') AS spentTime,
           c.id AS categoryId, c.name AS categoryName, c.icon AS categoryIcon, c.color AS categoryColor,
           COALESCE((SELECT SUM(amount_minor) FROM expense_payers WHERE expense_id = e.id AND person_id = ${me}), 0) AS myPaid,
           COALESCE((SELECT SUM(amount_minor) FROM expense_splits WHERE expense_id = e.id AND person_id = ${me}), 0) AS myShare,
           (SELECT GROUP_CONCAT(person_id) FROM expense_payers WHERE expense_id = e.id) AS payerIds
    FROM expenses e
    JOIN categories c ON c.id = e.category_id
    LEFT JOIN groups g ON g.id = e.group_id
    WHERE ${sql.join(conds, sql` AND `)}
    ORDER BY e.spent_on DESC, COALESCE(e.spent_time, '') DESC, e.created_at DESC
    LIMIT ${opts.limit ?? 200}
  `);
  return rows.map(({ myPaid, myShare, payerIds, ...r }) => ({
    ...r,
    myShareMinor: myShare,
    myNetMinor: myPaid - myShare,
    payerIds: payerIds ? payerIds.split(',') : [],
  }));
}
