import { describe, expect, it } from 'vitest';
import { logActivity } from '../src/db/repo/common';
import { getExpense, saveExpense } from '../src/db/repo/expenses';
import { isConflictRelevant, latestConflictAt } from '../src/features/sync/conflicts';
import { claimErrorText, groupInviteMessage, inviteLink, inviterName, parseInvite, personInviteMessage } from '../src/features/sync/inviteText';
import { accountSubtitle, relativeTime, syncStatusLine } from '../src/features/sync/statusText';
import { markReceiptUploaded, pendingReceipts } from '../src/features/receipts/repo';
import type { SyncStatus } from '../src/sync/protocol';
import { makeDb } from './helpers';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const st = (p: Partial<SyncStatus>): SyncStatus => ({ phase: 'idle', lastSyncedAt: null, pending: 0, rejected: 0, lastError: null, ...p });

describe('sync status wording', () => {
  it('relative time', () => {
    expect(relativeTime('2026-12-17T11:59:40Z', NOW)).toBe('just now');
    expect(relativeTime('2026-12-17T11:45:00Z', NOW)).toBe('15 min ago');
    expect(relativeTime('2026-12-17T09:00:00Z', NOW)).toBe('3 h ago');
    expect(relativeTime('2026-12-16T09:00:00Z', NOW)).toBe('yesterday');
    expect(relativeTime('2026-12-10T09:00:00Z', NOW)).toBe('7 days ago');
    expect(relativeTime('garbage', NOW)).toBe('a while ago');
  });

  it('puts the most important state first', () => {
    expect(syncStatusLine(st({ phase: 'syncing', pending: 3 }), NOW)).toBe('Syncing…');
    expect(syncStatusLine(st({ rejected: 1, pending: 4 }), NOW)).toBe('1 change couldn’t sync');
    expect(syncStatusLine(st({ phase: 'error', pending: 2 }), NOW)).toBe('Offline · 2 changes waiting');
    expect(syncStatusLine(st({ phase: 'error' }), NOW)).toBe('Couldn’t reach the server');
    expect(syncStatusLine(st({ pending: 1 }), NOW)).toBe('1 change waiting to sync');
    expect(syncStatusLine(st({ lastSyncedAt: '2026-12-17T11:58:00Z' }), NOW)).toBe('Synced 2 min ago');
    expect(syncStatusLine(st({}), NOW)).toBe('Not synced yet');
    expect(syncStatusLine(st({ phase: 'signed_out' }), NOW)).toBe('Signed out');
  });

  it('settings subtitle', () => {
    const s = st({ lastSyncedAt: '2026-12-17T11:59:59Z' });
    expect(accountSubtitle({ configured: false, signedIn: false, blocked: false, email: null }, s, NOW)).toMatch(/stays on this phone/);
    expect(accountSubtitle({ configured: true, signedIn: false, blocked: false, email: null }, s, NOW)).toMatch(/^Sign in/);
    expect(accountSubtitle({ configured: true, signedIn: true, blocked: true, email: 'a@b.co' }, s, NOW)).toMatch(/different account/);
    expect(accountSubtitle({ configured: true, signedIn: true, blocked: false, email: 'a@b.co' }, s, NOW)).toBe('a@b.co · Synced just now');
  });
});

describe('invites', () => {
  const token = 'Ab3_-'.repeat(8) + 'xyz';

  it('finds the token in anything a friend might paste', () => {
    const tricky = 'Goa & back?t=no thanks'; // a group can be called anything
    expect(parseInvite(personInviteMessage('Asha', 'Ravi', tricky, token))).toBe(token);
    expect(parseInvite(groupInviteMessage('Asha', tricky, token, '2027-01-06T10:00:00Z'))).toBe(token);
    expect(parseInvite(`  ${inviteLink(token)}\n`)).toBe(token);
    expect(parseInvite(token)).toBe(token);
    expect(parseInvite(inviteLink('ab+/='))).toBe('ab+/=');
    expect(parseInvite('hello')).toBeNull();
    expect(parseInvite('')).toBeNull();
    expect(parseInvite('hisaab://join?t=%E0%A4%A')).toBeNull();
    // Messages sent by builds up to 30 are still out there.
    expect(parseInvite(`Asha added you to “Goa Trip” on Hisaab. Join to see and settle your balance:\n\n${inviteLink(token)}\n\nLink not opening? Copy this whole message…`)).toBe(token);
  });

  it('one person’s invite names them, in words that hold up in the wrong chat', () => {
    expect(inviteLink('ab+/=')).toBe('hisaab://join?t=ab%2B%2F%3D');
    expect(personInviteMessage('Asha', 'Kabir', 'Goa Trip', 'tok')).toBe(
      [
        'Hi Kabir! Asha invited you to “Goa Trip” on Hisaab, to see and settle your balance.',
        'This invite is only for Kabir and works once. If you’re not Kabir, please don’t use it.',
        'hisaab://join?t=tok',
        'Link not opening? Copy this whole message, then in Hisaab open Groups → Join with an invite and paste it.',
      ].join('\n\n'),
    );
  });

  it('the group’s link says it is for everyone, and until when', () => {
    expect(groupInviteMessage('Asha', 'Goa Trip', 'tok', '2027-01-06T10:00:00Z')).toBe(
      [
        'Asha shared “Goa Trip” on Hisaab with everyone in the group, to see and settle your balance.',
        'This link is for the whole group. Open it, sign in and pick your own name. It works until 6 Jan.',
        'hisaab://join?t=tok',
        'Link not opening? Copy this whole message, then in Hisaab open Groups → Join with an invite and paste it. If Hisaab says the link isn’t valid, update the app and try again.',
      ].join('\n\n'),
    );
  });

  it('a phone set up without a name invites as "a friend", never as "You"', () => {
    expect([inviterName('Asha Rao'), inviterName('You'), inviterName(' me '), inviterName(null), inviterName('You', 'your friend')]).toEqual(['Asha Rao', 'A friend', 'A friend', 'A friend', 'your friend']);
  });

  it('explains claim failures', () => {
    expect(claimErrorText(new Error('invite expired'))).toMatch(/expired/);
    expect(claimErrorText({ message: 'Invite already used' })).toMatch(/already used/);
    expect(claimErrorText('invalid token')).toMatch(/isn’t valid/);
    expect(claimErrorText(new TypeError('Network request failed'))).toMatch(/connection/);
    expect(claimErrorText(42)).toMatch(/try again/);
    // The server's own names, as the transport reports them.
    const said = (code: string) => claimErrorText(new Error(`claim_group_invite: ${code}`));
    expect(said('invite_invalid_already_member')).toMatch(/already in this group.*Nothing was changed/);
    expect(said('invite_invalid_someone_else')).toMatch(/someone else.*Nothing was changed/);
    expect(said('invite_taken')).toMatch(/already joined with this name/);
    expect(said('invite_name_gone')).toMatch(/isn’t in the group any more/);
    expect(said('invite_revoked')).toMatch(/switched off/);
    expect(said('invite_used')).toMatch(/already used/);
  });

  it('builds up to 30 explain the new refusals as "isn’t valid", not as "try again"', () => {
    // Their claimErrorText looks for these words in this order; frozen here because those phones are out there.
    const old = (msg: string) => (/expired/.test(msg) ? 'expired' : /used|claimed/.test(msg) ? 'used' : /invalid|not found|no invite/.test(msg) ? 'not valid' : 'try again');
    for (const code of ['invite_invalid_already_member', 'invite_invalid_someone_else', 'invite_invalid_group_link']) expect(old(`claim_invite: ${code}`)).toBe('not valid');
  });
});

function addExpense(db: ReturnType<typeof makeDb>['db'], me: string, receiptUri?: string | null) {
  const res = saveExpense(db, {
    groupId: null, description: 'Lunch', categoryId: 'cat_food', currency: 'INR', amountMinor: 500, spentOn: '2026-12-17',
    payers: [{ personId: me, amountMinor: 500 }], splitType: 'equal', splitInputs: [{ personId: me }], receiptUri,
  });
  if (!res.ok) throw new Error('save failed');
  return res.value.id;
}

describe('receipts bookkeeping', () => {
  it('lists local receipts and swaps in the storage path with a rev bump', () => {
    const { db, me } = makeDb();
    const a = addExpense(db, me, 'file:///docs/receipts/x.jpg');
    addExpense(db, me, null);
    addExpense(db, me, 'sb://receipts/personal/old.jpg');
    expect(pendingReceipts(db, 'u1')).toEqual([{ expenseId: a, groupId: null, localUri: 'file:///docs/receipts/x.jpg', path: `personal-u1/${a}.jpg` }]);

    const before = getExpense(db, a)!;
    expect(markReceiptUploaded(db, a, 'file:///docs/receipts/x.jpg', `personal-u1/${a}.jpg`)).toBe(true);
    const after = getExpense(db, a)!;
    expect(after.receiptUri).toBe(`sb://receipts/personal-u1/${a}.jpg`);
    expect(after.rev).toBe(before.rev + 1);
    expect(after.dirty).toBe(1);
    expect(pendingReceipts(db, 'u1')).toEqual([]);
  });

  it('does not clobber a receipt the user changed during upload', () => {
    const { db, me } = makeDb();
    const a = addExpense(db, me, 'file:///docs/receipts/new.jpg');
    expect(markReceiptUploaded(db, a, 'file:///docs/receipts/old.jpg', `personal-u1/${a}.jpg`)).toBe(false);
    expect(getExpense(db, a)!.receiptUri).toBe('file:///docs/receipts/new.jpg');
  });

  it('editing without receiptUri keeps the receipt; null removes it', () => {
    const { db, me } = makeDb();
    const a = addExpense(db, me, 'file:///r.jpg');
    const base = { id: a, groupId: null, description: 'Lunch 2', categoryId: 'cat_food', currency: 'INR', amountMinor: 600, spentOn: '2026-12-17', payers: [{ personId: me, amountMinor: 600 }], splitType: 'equal' as const, splitInputs: [{ personId: me }] };
    expect(saveExpense(db, base).ok).toBe(true);
    expect(getExpense(db, a)!.receiptUri).toBe('file:///r.jpg');
    expect(saveExpense(db, { ...base, receiptUri: null }).ok).toBe(true);
    expect(getExpense(db, a)!.receiptUri).toBeNull();
  });
});

describe('conflict notice', () => {
  it('finds the latest discarded concurrent edit and judges relevance', () => {
    const { db, me } = makeDb();
    const a = addExpense(db, me);
    expect(latestConflictAt(db, a)).toBeNull();
    logActivity(db, { entityType: 'expense', entityId: a, groupId: null, action: 'update', actorPersonId: me, summary: 'Concurrent edit discarded (server version newer)' });
    expect(latestConflictAt(db, a)).not.toBeNull();

    expect(isConflictRelevant('2026-12-17T10:00:00Z', '2026-12-17T09:00:00Z')).toBe(true);
    expect(isConflictRelevant('2026-12-17T08:00:00Z', '2026-12-17T09:00:00Z')).toBe(true); // within a day
    expect(isConflictRelevant('2026-12-10T08:00:00Z', '2026-12-17T09:00:00Z')).toBe(false);
    expect(isConflictRelevant(null, '2026-12-17T09:00:00Z')).toBe(false);
  });
});
