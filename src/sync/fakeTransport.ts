/**
 * In-memory server with the protocol's semantics: one global seq, LWW by (rev, updated_at) with
 * ties to the server, per-row stale/rejected, RLS-equivalent visibility, person aliases, and
 * invites with merge. Used by tests; also handy as a dev loopback.
 *
 * Mirrors supabase/migrations/*_sync.sql. When the two disagree, the SQL is the authority and this
 * file is the bug; test/sync-pg.test.ts runs the same scenarios against real Postgres.
 */
import type { ClaimResult, ExpenseDoc, InviteResult, PersonAlias, PullChange, PullResult, PushChanges, PushResult, PushResultItem, RegisterResult, Row, RowTable, SyncTable, SyncTransport } from './protocol';
import { ROW_TABLES } from './protocol';

type SRow = Row & { owner_user_id?: string | null; server_seq: number };
interface SExpense {
  expense: SRow;
  payers: ExpenseDoc['payers'];
  splits: ExpenseDoc['splits'];
}

const ms = (v: unknown) => {
  const n = new Date(String(v ?? '')).getTime();
  return Number.isNaN(n) ? 0 : n;
};
const newer = (a: Row, b: Row) => {
  // true when `a` is strictly newer than `b`
  const ar = Number(a.rev ?? 0);
  const br = Number(b.rev ?? 0);
  return ar !== br ? ar > br : ms(a.updated_at) > ms(b.updated_at);
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const PERSON_COLS: Partial<Record<SyncTable, string[]>> = {
  group_members: ['person_id'],
  settlements: ['from_person_id', 'to_person_id', 'created_by'],
  groups: ['created_by'],
  people: ['created_by'],
  incomes: ['created_by'],
  recurring_rules: ['created_by'],
  activity_log: ['actor_person_id'],
  messages: ['author_person_id'],
};

class Rejected extends Error {}

export class FakeServer {
  seq = 0;
  readonly rows: Record<RowTable, Map<string, SRow>> = Object.fromEntries(ROW_TABLES.map((t) => [t, new Map()])) as never;
  readonly expenses = new Map<string, SExpense>();
  readonly aliases: PersonAlias[] = [];
  private readonly invites = new Map<string, { group_id: string; person_id: string; expires: number; used: boolean }>();
  private tokenN = 0;

  constructor(systemCategoryIds: string[] = []) {
    for (const id of systemCategoryIds) {
      this.rows.categories.set(id, { id, name: id, icon: '•', color: '#000', kind: id.startsWith('inc_') ? 'income' : 'expense', is_system: true, rev: 1, updated_at: '1970-01-01T00:00:00.000Z', server_seq: 0, owner_user_id: null });
    }
  }

  transport(uid: string): SyncTransport {
    return {
      register: async (self) => this.register(uid, self),
      push: async (c) => this.push(uid, clone(c)),
      pull: async (cursor, max) => this.pull(uid, cursor, max),
      createInvite: async (g, p) => this.createInvite(uid, g, p),
      claimInvite: async (t) => this.claimInvite(uid, t),
    };
  }

  // ---------------------------------------------------------------- RLS equivalents
  private myPersonIds(uid: string) {
    return new Set([...this.rows.people.values()].filter((p) => p.user_id === uid && !p.deleted_at).map((p) => p.id));
  }
  isGroupMember(uid: string, gid: string | null | undefined): boolean {
    if (!gid) return false;
    const mine = this.myPersonIds(uid);
    for (const m of this.rows.group_members.values()) if (m.group_id === gid && !m.deleted_at && mine.has(String(m.person_id))) return true;
    return this.rows.groups.get(gid)?.owner_user_id === uid;
  }
  private canAccess(uid: string, gid: unknown, owner: unknown) {
    return gid ? this.isGroupMember(uid, String(gid)) : owner === uid;
  }
  private canSeeRow(uid: string, t: RowTable, r: SRow): boolean {
    switch (t) {
      case 'people':
        return (
          r.user_id === uid ||
          r.owner_user_id === uid ||
          [...this.rows.group_members.values()].some((m) => m.person_id === r.id && this.isGroupMember(uid, String(m.group_id)))
        );
      case 'groups':
        return this.isGroupMember(uid, r.id);
      case 'group_members':
        return this.isGroupMember(uid, String(r.group_id));
      case 'categories':
        return !!r.is_system || r.owner_user_id === uid || [...this.expenses.values()].some((e) => e.expense.category_id === r.id && this.canSeeExpense(uid, e));
      case 'settlements':
      case 'activity_log':
        return this.canAccess(uid, r.group_id, r.owner_user_id);
      case 'messages':
        return this.isGroupMember(uid, String(r.group_id));
      default:
        return r.owner_user_id === uid; // incomes, rules, recurring_rules
    }
  }
  private canSeeExpense(uid: string, e: SExpense) {
    return this.canAccess(uid, e.expense.group_id, e.expense.owner_user_id);
  }

  private resolve(id: unknown): unknown {
    let cur = id;
    for (let i = 0; i < 10; i++) {
      const a = this.aliases.find((x) => x.old_id === cur);
      if (!a) return cur;
      cur = a.new_id;
    }
    return cur;
  }

  // ---------------------------------------------------------------- register
  register(uid: string, self: Row): RegisterResult {
    const canon = [...this.rows.people.values()].find((p) => p.user_id === uid && !p.deleted_at);
    if (canon) return { person_id: canon.id, remapped: canon.id !== self.id };
    const existing = this.rows.people.get(self.id);
    if (existing && existing.user_id && existing.user_id !== uid) throw new Error('person belongs to another account');
    this.rows.people.set(self.id, { ...(existing ?? {}), ...self, user_id: uid, owner_user_id: existing?.owner_user_id ?? uid, server_seq: ++this.seq } as SRow);
    return { person_id: self.id, remapped: false };
  }

  // ---------------------------------------------------------------- push
  push(uid: string, changes: PushChanges): PushResult {
    const results: PushResultItem[] = [];
    for (const t of ROW_TABLES) for (const r of changes.rows[t] ?? []) results.push(this.applyRow(uid, t, r));
    for (const d of changes.expenses ?? []) results.push(this.applyExpense(uid, d));
    return { results };
  }

  private exists(t: RowTable, id: unknown) {
    return typeof id === 'string' && this.rows[t].has(id);
  }

  private checkRefs(t: RowTable, r: Row) {
    const need = (ok: boolean, what: string) => {
      if (!ok) throw new Rejected(`23503: missing ${what}`);
    };
    if (t === 'group_members') {
      need(this.exists('groups', r.group_id), 'group');
      need(this.exists('people', r.person_id), 'person');
    }
    if (t === 'settlements') {
      if (r.group_id) need(this.exists('groups', r.group_id), 'group');
      need(this.exists('people', r.from_person_id) && this.exists('people', r.to_person_id), 'person');
      if (r.from_person_id === r.to_person_id) throw new Rejected('23514: self settlement');
    }
    if (t === 'incomes') need(this.exists('categories', r.category_id), 'category');
  }

  private applyRow(uid: string, t: RowTable, incoming: Row): PushResultItem {
    try {
      const r: Row = { ...incoming };
      for (const c of PERSON_COLS[t] ?? []) if (r[c]) r[c] = this.resolve(r[c]);
      delete r.owner_user_id;
      delete r.server_seq;
      const cur = this.rows[t].get(r.id);
      if (t === 'categories' && (r.is_system || cur?.is_system)) return { table: t, id: r.id, status: 'stale', server_seq: cur?.server_seq ?? 0 };
      if (t === 'activity_log') {
        if (cur) return { table: t, id: r.id, status: 'stale', server_seq: cur.server_seq };
        if (!this.canAccess(uid, r.group_id, uid)) throw new Rejected('42501: rls');
        const row = { ...r, owner_user_id: uid, server_seq: ++this.seq } as SRow;
        this.rows[t].set(r.id, row);
        return { table: t, id: r.id, status: 'applied', server_seq: row.server_seq };
      }
      // Authorisation (RLS insert/update policies).
      const owner = cur?.owner_user_id ?? uid;
      const allowed = (() => {
        switch (t) {
          case 'people':
            if (cur) return cur.user_id === uid || (!cur.user_id && (cur.owner_user_id === uid || this.canSeeRow(uid, 'people', cur)));
            return true;
          case 'groups':
            return cur ? this.isGroupMember(uid, r.id) : true;
          case 'group_members':
            return this.isGroupMember(uid, String(r.group_id)) && (!cur || this.isGroupMember(uid, String(cur.group_id)));
          case 'settlements':
            return this.canAccess(uid, r.group_id, owner) && (!cur || this.canAccess(uid, cur.group_id, cur.owner_user_id));
          case 'messages':
            // Mirrors the server: members may post as one of their own people; only the author edits.
            if (cur) return cur.owner_user_id === uid && cur.group_id === r.group_id && cur.author_person_id === r.author_person_id;
            return this.isGroupMember(uid, String(r.group_id)) && this.myPersonIds(uid).has(String(r.author_person_id));
          default:
            return owner === uid;
        }
      })();
      if (!allowed) throw new Rejected('42501: new row violates row-level security policy');
      this.checkRefs(t, r);
      if (cur && !newer(r, cur)) return { table: t, id: r.id, status: 'stale', server_seq: cur.server_seq };
      // user_id is read-only on push: only register/claim set it.
      const row = { ...(cur ?? {}), ...r, user_id: t === 'people' ? (cur?.user_id ?? null) : r.user_id, owner_user_id: owner, server_seq: ++this.seq } as SRow;
      if (t !== 'people') delete row.user_id;
      this.rows[t].set(r.id, row);
      return { table: t, id: r.id, status: 'applied', server_seq: row.server_seq };
    } catch (e) {
      return { table: t, id: incoming.id, status: 'rejected', error: e instanceof Error ? e.message : String(e) };
    }
  }

  private applyExpense(uid: string, doc: ExpenseDoc): PushResultItem {
    const id = doc.expense.id;
    try {
      const ex: Row = { ...doc.expense };
      delete ex.owner_user_id;
      delete ex.server_seq;
      const cur = this.expenses.get(id);
      const owner = cur?.expense.owner_user_id ?? uid;
      if (!this.canAccess(uid, ex.group_id, owner) || (cur && !this.canSeeExpense(uid, cur))) throw new Rejected('42501: rls');
      if (ex.group_id && !this.exists('groups', ex.group_id)) throw new Rejected('23503: missing group');
      if (!this.exists('categories', ex.category_id)) throw new Rejected('23503: missing category');
      const payers = doc.payers.map((p) => ({ ...p, person_id: String(this.resolve(p.person_id)) }));
      const splits = doc.splits.map((s) => ({ ...s, person_id: String(this.resolve(s.person_id)) }));
      for (const p of [...payers, ...splits]) if (!this.exists('people', p.person_id)) throw new Rejected('23503: missing person');
      if (!ex.deleted_at) {
        const sum = (xs: { amount_minor: number }[]) => xs.reduce((a, x) => a + Number(x.amount_minor), 0);
        if (sum(payers) !== Number(ex.amount_minor) || sum(splits) !== Number(ex.amount_minor)) throw new Rejected('23514: sums');
      }
      if (cur && !newer(ex, cur.expense)) {
        this.rows.activity_log.set(`stale-${++this.tokenN}`, {
          id: `stale-${this.tokenN}`,
          entity_type: 'expense',
          entity_id: id,
          group_id: cur.expense.group_id ?? null,
          action: 'update',
          summary: 'Concurrent edit discarded (server version newer)',
          owner_user_id: uid,
          created_at: new Date().toISOString(),
          server_seq: ++this.seq,
        } as SRow);
        return { table: 'expenses', id, status: 'stale', server_seq: cur.expense.server_seq };
      }
      const expense = { ...ex, owner_user_id: owner, server_seq: ++this.seq } as SRow;
      this.expenses.set(id, { expense, payers, splits });
      return { table: 'expenses', id, status: 'applied', server_seq: expense.server_seq };
    } catch (e) {
      return { table: 'expenses', id, status: 'rejected', error: e instanceof Error ? e.message : String(e) };
    }
  }

  // ---------------------------------------------------------------- pull
  pull(uid: string, cursor: number, max: number): PullResult {
    type Item = { seq: number; change?: PullChange; alias?: PersonAlias };
    const items: Item[] = [];
    for (const t of ROW_TABLES) {
      for (const r of this.rows[t].values()) {
        if (r.server_seq > cursor && this.canSeeRow(uid, t, r)) items.push({ seq: r.server_seq, change: { table: t, server_seq: r.server_seq, row: clone(r) } });
      }
    }
    for (const e of this.expenses.values()) {
      if (e.expense.server_seq > cursor && this.canSeeExpense(uid, e)) {
        items.push({ seq: e.expense.server_seq, change: { table: 'expenses', server_seq: e.expense.server_seq, doc: clone({ expense: e.expense, payers: e.payers, splits: e.splits }) as unknown as ExpenseDoc } });
      }
    }
    for (const a of this.aliases) if (a.server_seq > cursor) items.push({ seq: a.server_seq, alias: a });
    items.sort((a, b) => a.seq - b.seq);
    const page = items.slice(0, max);
    return {
      changes: page.filter((i) => i.change).map((i) => i.change!),
      aliases: page.filter((i) => i.alias).map((i) => clone(i.alias!)),
      next_cursor: page.length ? page[page.length - 1].seq : cursor,
      has_more: items.length > max,
    };
  }

  // ---------------------------------------------------------------- invites
  createInvite(uid: string, groupId: string, personId: string): InviteResult {
    if (!this.isGroupMember(uid, groupId)) throw new Error('42501: not a member of this group');
    const p = this.rows.people.get(personId);
    const m = [...this.rows.group_members.values()].find((x) => x.group_id === groupId && x.person_id === personId && !x.deleted_at);
    if (!p || !m || p.user_id) throw new Error('P0001: person is not an unclaimed member of this group');
    const token = `tok_${++this.tokenN}_${Math.random().toString(36).slice(2)}`;
    const expires = Date.now() + 14 * 86_400_000;
    this.invites.set(token, { group_id: groupId, person_id: personId, expires, used: false });
    return { token, expires_at: new Date(expires).toISOString() };
  }

  claimInvite(uid: string, token: string): ClaimResult {
    const inv = this.invites.get(token);
    if (!inv || inv.used || inv.expires < Date.now()) throw new Error('P0001: invite is invalid or expired');
    const ph = this.rows.people.get(inv.person_id)!;
    if (ph.user_id && ph.user_id !== uid) throw new Error('P0001: already claimed');
    inv.used = true;
    const old = [...this.rows.people.values()].find((p) => p.user_id === uid && !p.deleted_at && p.id !== ph.id);
    const bump = (r: SRow) => {
      r.server_seq = ++this.seq;
    };
    ph.user_id = uid;
    bump(ph);
    if (!old) return { group_id: inv.group_id, person_id: ph.id, merged_from: null };
    const now = new Date().toISOString();
    for (const m of this.rows.group_members.values()) {
      if (m.person_id !== old.id) continue;
      const dup = [...this.rows.group_members.values()].some((x) => x.group_id === m.group_id && x.person_id === ph.id);
      if (dup) m.deleted_at = m.deleted_at ?? now;
      else m.person_id = ph.id;
      m.rev = Number(m.rev ?? 1) + 1;
      m.updated_at = now;
      bump(m);
    }
    for (const e of this.expenses.values()) {
      let touched = false;
      for (const key of ['payers', 'splits'] as const) {
        const list = e[key] as { id: string; person_id: string; amount_minor: number; input_value?: number | null }[];
        const o = list.find((x) => x.person_id === old.id);
        if (!o) continue;
        touched = true;
        const n = list.find((x) => x.person_id === ph.id);
        if (n) {
          n.amount_minor += o.amount_minor;
          if (key === 'splits') n.input_value = n.input_value != null && o.input_value != null ? n.input_value + o.input_value : null;
          list.splice(list.indexOf(o), 1);
        } else o.person_id = ph.id;
      }
      if (e.expense.created_by === old.id) {
        e.expense.created_by = ph.id;
        touched = true;
      }
      if (touched) bump(e.expense);
    }
    for (const t of ['settlements', 'groups', 'people', 'incomes', 'recurring_rules', 'activity_log', 'messages'] as const) {
      for (const r of this.rows[t].values()) {
        let touched = false;
        for (const c of PERSON_COLS[t] ?? []) {
          if (r[c] === old.id) {
            r[c] = ph.id;
            touched = true;
          }
        }
        if (t === 'settlements' && touched && r.from_person_id === r.to_person_id) r.deleted_at = r.deleted_at ?? now;
        if (touched) bump(r);
      }
    }
    old.deleted_at = now;
    old.user_id = null;
    bump(old);
    this.aliases.push({ old_id: old.id, new_id: ph.id, server_seq: ++this.seq });
    return { group_id: inv.group_id, person_id: ph.id, merged_from: old.id };
  }
}
