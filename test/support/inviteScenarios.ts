/**
 * Who an invite is for, and one link for the whole group. Runs against the FakeTransport server and
 * real Postgres, like syncScenarios.ts. The rule behind most of these: a link never merges two people
 * who are both in a group (Dec 30: a member opened a friend's invite and their shares were added up).
 */
import { expect, it } from 'vitest';
import { addMembers, createGroup, listGroupMembers, listGroups, removeMember } from '../../src/db/repo/groups';
import type { InvitePreview } from '../../src/sync/protocol';
import { balances, device, equalExpense, expenseShape, sharedTrip, type Backend, type Device } from './syncScenarios';

/** Asha's trip with friends added by name, one bill split by everyone (unless `settled`), uploaded. */
export async function tripOf(backend: Backend, names: string[], name = 'Goa', settled = false) {
  const a = device(backend, await backend.newUser());
  const groupId = createGroup(a.db, { name, type: 'trip', newMembers: names.map((displayName) => ({ displayName })) });
  const id = (n: string) => listGroupMembers(a.db, groupId).find((m) => m.displayName === n)!.id;
  const bill = settled ? '' : equalExpense(a, groupId, a.me(), listGroupMembers(a.db, groupId).map((m) => m.id), 120000, 'Villa');
  await a.sync();
  return { a, groupId, id, bill };
}
export async function friend(backend: Backend): Promise<Device> {
  const d = device(backend, await backend.newUser());
  await d.sync();
  return d;
}
const names = (d: Device, groupId: string) => listGroupMembers(d.db, groupId).map((m) => m.displayName).sort();
const statuses = (p: InvitePreview) => Object.fromEntries(p.members.map((m) => [m.name, m.status]));

export function defineInviteScenarios(getBackend: () => Backend) {
  it('an invite says whose it is before anyone joins, and shows names only', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    const { token } = await a.transport.createInvite(groupId, id('Kabir'));
    const k = await friend(backend);
    const p = await k.transport.previewInvite(token);
    expect(p).toMatchObject({ kind: 'person', group_id: groupId, group_name: 'Goa', you: null, members: [{ id: id('Kabir'), name: 'Kabir', status: 'free' }] });
    expect(Object.keys(p).sort()).toEqual(['expires_at', 'from_name', 'group_id', 'group_name', 'kind', 'members', 'you']);
    expect(Object.keys(p.members[0]).sort()).toEqual(['id', 'name', 'status']);
    expect(await k.transport.previewInvite(token)).toEqual(p); // looking changes nothing
    expect((await k.transport.claimInvite(token)).person_id).toBe(id('Kabir'));
    await expect(k.transport.previewInvite('nonsense')).rejects.toThrow(/invalid/);
  });

  it('a member who already joined opens a friend’s invite: refused, and nobody’s share moves', async () => {
    const backend = getBackend();
    const { a, groupId, id, bill } = await tripOf(backend, ['Kabir', 'Ishaan', 'Meera']);
    const ishaan = await friend(backend);
    await ishaan.transport.claimInvite((await a.transport.createInvite(groupId, id('Ishaan'))).token);
    await ishaan.sync();
    await a.sync();
    const before = { balances: balances(a, groupId), bill: expenseShape(a, bill) };

    const { token } = await a.transport.createInvite(groupId, id('Kabir'));
    const p = await ishaan.transport.previewInvite(token);
    expect(p.you).toEqual({ id: id('Ishaan'), name: 'Ishaan' });
    expect(p.members.map((m) => m.name)).toEqual(['Kabir']);
    // Builds up to 30 don't ask first and claim straight away. They can only explain "invalid".
    await expect(ishaan.transport.claimInvite(token)).rejects.toThrow(/invite_invalid_already_member/);

    for (const d of [ishaan, a]) await d.sync();
    for (const d of [ishaan, a]) {
      expect(names(d, groupId)).toEqual(expect.arrayContaining(['Kabir', 'Meera', 'Ishaan']));
      expect(balances(d, groupId)).toEqual(before.balances);
      expect(expenseShape(d, bill)).toEqual(before.bill);
    }
    // The invite wasn't used up: Kabir can still join with it.
    const kabir = await friend(backend);
    expect((await kabir.transport.claimInvite(token)).person_id).toBe(id('Kabir'));
    await kabir.sync();
    expect(balances(kabir, groupId)).toEqual(before.balances);
  });

  it('the same mistake through ANOTHER group is refused too: two people in one group stay two people', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    const ishaan = await friend(backend);
    await ishaan.transport.claimInvite((await a.transport.createInvite(groupId, id('Ishaan'))).token);
    await ishaan.sync();
    const flat = createGroup(a.db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Zoya' }], existingMemberIds: [id('Kabir')] });
    await a.sync();
    const before = balances(a, groupId);
    for (const token of [(await a.transport.createInvite(flat, id('Kabir'))).token, (await a.transport.createGroupInvite(flat)).token]) {
      const p = await ishaan.transport.previewInvite(token);
      expect(p.you).toBeNull();
      expect(statuses(p).Kabir).toBe('not_you');
      await expect(p.kind === 'person' ? ishaan.transport.claimInvite(token) : ishaan.transport.claimGroupInvite(token, id('Kabir'))).rejects.toThrow(/invite_invalid_someone_else/);
    }
    await ishaan.sync();
    await a.sync();
    expect(balances(a, groupId)).toEqual(before);
    expect(names(ishaan, groupId)).toEqual(names(a, groupId));
  });

  it('one group link: every friend picks their own name, and all phones agree', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan', 'Meera']);
    const { token } = await a.transport.createGroupInvite(groupId);
    const before = balances(a, groupId);
    const joined: Device[] = [];
    for (const name of ['Ishaan', 'Kabir', 'Meera']) {
      const f = await friend(backend);
      const p = await f.transport.previewInvite(token);
      expect(p).toMatchObject({ kind: 'group', group_name: 'Goa', you: null });
      expect(statuses(p)[name]).toBe('free');
      expect(Object.values(statuses(p)).filter((s) => s === 'joined')).toHaveLength(1 + joined.length);
      const res = await f.transport.claimGroupInvite(token, id(name));
      expect(res).toMatchObject({ group_id: groupId, person_id: id(name) });
      await f.sync();
      expect(f.me()).toBe(id(name));
      joined.push(f);
    }
    await a.sync();
    for (const d of [a, ...joined]) {
      expect(names(d, groupId)).toEqual(names(a, groupId));
      expect(names(d, groupId)).toHaveLength(4);
      expect(balances(d, groupId)).toEqual(before);
    }
  });

  it('two friends pick the same name: the second is told it is taken and can pick another', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    const { token } = await a.transport.createGroupInvite(groupId);
    const [x, y] = [await friend(backend), await friend(backend)];
    const tries = await Promise.allSettled([x, y].map((d) => d.transport.claimGroupInvite(token, id('Kabir'))));
    expect(tries.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(String((tries.find((t) => t.status === 'rejected') as PromiseRejectedResult).reason)).toMatch(/invite_taken/);
    const loser = tries[0].status === 'rejected' ? x : y;
    expect(statuses(await loser.transport.previewInvite(token)).Kabir).toBe('joined');
    expect((await loser.transport.claimGroupInvite(token, id('Ishaan'))).person_id).toBe(id('Ishaan'));
  });

  it('someone already in the group opens the group link: told who they are, can’t become anyone else', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    const { token } = await a.transport.createGroupInvite(groupId);
    const ishaan = await friend(backend);
    await ishaan.transport.claimGroupInvite(token, id('Ishaan'));
    await ishaan.sync();
    const before = balances(ishaan, groupId);
    expect((await ishaan.transport.previewInvite(token)).you).toEqual({ id: id('Ishaan'), name: 'Ishaan' });
    await expect(ishaan.transport.claimGroupInvite(token, id('Kabir'))).rejects.toThrow(/already_member/);
    await expect(a.transport.claimGroupInvite(token, id('Kabir'))).rejects.toThrow(/already_member/); // the one who shared it, too
    // Tapping Join again after a dropped connection is harmless.
    expect(await ishaan.transport.claimGroupInvite(token, id('Ishaan'))).toEqual({ group_id: groupId, person_id: id('Ishaan'), merged_from: null });
    await ishaan.sync();
    expect(balances(ishaan, groupId)).toEqual(before);
  });

  it('a name that isn’t on the list: added by the sender, then the same link works', async () => {
    const backend = getBackend();
    const { a, groupId } = await tripOf(backend, ['Kabir']);
    const { token } = await a.transport.createGroupInvite(groupId);
    const tara = await friend(backend);
    expect(statuses(await tara.transport.previewInvite(token)).Tara).toBeUndefined();
    await expect(tara.transport.claimGroupInvite(token, tara.me())).rejects.toThrow(/invite_name_gone/);
    addMembers(a.db, groupId, [{ displayName: 'Tara' }]);
    await a.sync();
    const p = await tara.transport.previewInvite(token);
    const me = p.members.find((m) => m.name === 'Tara')!;
    expect(me.status).toBe('free');
    await tara.transport.claimGroupInvite(token, me.id);
    await tara.sync();
    expect(names(tara, groupId)).toContain('Tara');
  });

  it('a group link can be switched off by any member; whoever joined stays', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    expect(await a.transport.groupInviteStatus(groupId)).toEqual({ expires_at: null });
    const links = [await a.transport.createGroupInvite(groupId), await a.transport.createGroupInvite(groupId)];
    expect(Date.parse((await a.transport.groupInviteStatus(groupId)).expires_at!)).toBe(Date.parse(links[1].expires_at));
    const kabir = await friend(backend);
    await kabir.transport.claimGroupInvite(links[0].token, id('Kabir'));
    const personal = await a.transport.createInvite(groupId, id('Ishaan'));

    expect(await kabir.transport.revokeGroupInvites(groupId)).toEqual({ revoked: 2 });
    expect(await a.transport.groupInviteStatus(groupId)).toEqual({ expires_at: null });
    const late = await friend(backend);
    for (const { token } of links) {
      await expect(late.transport.previewInvite(token)).rejects.toThrow(/invite_revoked/);
      await expect(late.transport.claimGroupInvite(token, id('Ishaan'))).rejects.toThrow(/invite_revoked/);
    }
    expect((await kabir.transport.claimGroupInvite(links[0].token, id('Kabir'))).merged_from).toBeNull(); // retry after joining
    await kabir.sync();
    expect(listGroups(kabir.db).map((g) => g.id)).toContain(groupId);
    expect((await late.transport.claimInvite(personal.token)).person_id).toBe(id('Ishaan')); // personal invites aren't touched
  });

  it('a group link stops when the person who shared it leaves the group', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan'], 'Goa', true);
    const kabir = await friend(backend);
    await kabir.transport.claimInvite((await a.transport.createInvite(groupId, id('Kabir'))).token);
    const { token } = await kabir.transport.createGroupInvite(groupId);
    const late = await friend(backend);
    expect(statuses(await late.transport.previewInvite(token)).Ishaan).toBe('free');
    await a.sync();
    expect(removeMember(a.db, groupId, id('Kabir')).ok).toBe(true);
    await a.sync();
    await expect(late.transport.previewInvite(token)).rejects.toThrow(/invite_revoked/);
    await expect(late.transport.claimGroupInvite(token, id('Ishaan'))).rejects.toThrow(/invite_revoked/);
  });

  it('outsiders can’t make, see or stop a group’s link, and builds up to 30 refuse a group link cleanly', async () => {
    const backend = getBackend();
    const { a, groupId, id } = await tripOf(backend, ['Kabir']);
    const { token } = await a.transport.createGroupInvite(groupId);
    const m = await friend(backend);
    await expect(m.transport.createGroupInvite(groupId)).rejects.toThrow(/not a member/);
    await expect(m.transport.groupInviteStatus(groupId)).rejects.toThrow(/not a member/);
    await expect(m.transport.revokeGroupInvites(groupId)).rejects.toThrow(/not a member/);
    await expect(m.transport.claimInvite(token)).rejects.toThrow(/invite_invalid/); // what an old build calls
    // A personal invite can't be used to pick somebody else.
    const personal = await a.transport.createInvite(groupId, id('Kabir'));
    await expect(m.transport.claimGroupInvite(personal.token, id('Kabir'))).rejects.toThrow(/invite_invalid/);
  });

  it('a friend with a group of their own joins a second one by link: still one person in both', async () => {
    const backend = getBackend();
    const { a, b, groupId, bob, ravi } = await sharedTrip(backend);
    equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 90000, 'Villa');
    await a.sync();
    const c = await tripOf(backend, ['Bobby', 'Zoya'], 'Flat');
    const { token } = await c.a.transport.createGroupInvite(c.groupId);
    const net = () => balances(b, groupId)![0][1] as [string, number][];
    await b.sync();
    const owed = net().find(([p]) => p === b.me())![1];
    const res = await b.transport.claimGroupInvite(token, c.id('Bobby'));
    expect(res.merged_from).toBe(bob);
    await b.sync();
    await a.sync();
    expect(b.me()).toBe(c.id('Bobby'));
    expect(net().find(([p]) => p === b.me())![1]).toBe(owed);
    expect(balances(b, groupId)).toEqual(balances(a, groupId));
    expect(names(b, groupId)).toHaveLength(3);
    expect(names(b, c.groupId)).toHaveLength(3);
  });
}
