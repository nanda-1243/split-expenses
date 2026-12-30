/**
 * What happens after an invite is opened while signed in: first say whose it is, then join.
 *
 *   one person's invite  "This invite is for Kabir." → Join as Kabir, or I'm not Kabir
 *   the group's link     pick your own name from the members → Join as …
 *   already in the group nothing to join: say who you are there, and open the group
 *
 * Joining merges you into that member, so your name becomes the friend's spelling of it. If you
 * already had a name of your own, you choose which of the two everyone sees; the choice syncs.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../../db/client';
import { getSelfPersonId } from '../../db/repo/common';
import { getTransport, syncNow } from '../../sync/index';
import type { InviteMember, InvitePreview } from '../../sync/protocol';
import { Button, Card, T } from '../../ui/components';
import { RadioRow } from '../../ui/RadioRow';
import { space, useTheme } from '../../ui/theme';
import { NameChoice } from '../profile/NameChoice';
import { compareSelfName, selfName, setSelfName } from '../profile/selfName';
import { claimErrorText, inviterName } from './inviteText';

const MEMBER_HINT: Record<InviteMember['status'], string | undefined> = {
  free: undefined,
  joined: 'Already joined',
  not_you: 'Not you: you share another group',
};

/** The invite, or why it can't be used, in words. */
async function fetchInvite(token: string): Promise<InvitePreview | string> {
  const transport = getTransport();
  if (!transport) return 'Sync isn’t ready yet. Try again in a moment.';
  return transport.previewInvite(token).catch(claimErrorText);
}

export function InviteSteps({ token }: { token: string }) {
  const t = useTheme();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [notMe, setNotMe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Your name before joining, kept across retries: a background sync may do the merge in between. */
  const nameBefore = useRef<string | null | undefined>(undefined);
  const [naming, setNaming] = useState<{ groupId: string; mine: string; offered: string } | null>(null);
  const [name, setName] = useState<string | null>(null);

  const show = (found: InvitePreview | string) => {
    setInvite(typeof found === 'string' ? null : found);
    setError(typeof found === 'string' ? found : null);
  };
  useEffect(() => {
    let current = true;
    void fetchInvite(token).then((found) => current && show(found));
    return () => {
      current = false;
    };
  }, [token]);

  const open = (groupId: string) => {
    void syncNow(); // the group may not be on this phone yet; its page waits for it
    router.replace(`/group/${groupId}`);
  };

  const join = async (personId: string) => {
    const transport = getTransport();
    if (!transport || !invite) return setError('Sync isn’t ready yet. Try again in a moment.');
    setError(null);
    setBusy(true);
    try {
      if (nameBefore.current === undefined) nameBefore.current = selfName(getDb().db);
      const res = await (invite.kind === 'group' ? transport.claimGroupInvite(token, personId) : transport.claimInvite(token));
      await syncNow(); // pull the group now; never rejects
      const { db } = getDb();
      if (getSelfPersonId(db) !== res.person_id) {
        // Joined on the server, but the group isn't on this phone yet. Joining again is harmless.
        return setError('You’ve joined, but the group couldn’t be downloaded. Check your connection and tap the button again.');
      }
      const mine = nameBefore.current;
      const offered = selfName(db);
      if (mine && offered && compareSelfName(mine, offered) === 'ask') return setNaming({ groupId: res.group_id, mine, offered });
      if (mine && !offered) setSelfName(db, mine);
      router.replace(`/group/${res.group_id}`);
    } catch (e) {
      const text = claimErrorText(e);
      if (invite.kind === 'group') {
        // Somebody may have taken that name a moment ago: show the list as it is now.
        setPicked(null);
        show(await fetchInvite(token));
      }
      setError(text);
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    if (!naming || !name) return;
    setSelfName(getDb().db, name);
    open(naming.groupId); // its sync tells the group; if that fails, the scheduler retries
  };

  let title = 'You’re invited';
  let body;
  if (naming) {
    title = 'Your name in the group';
    body = (
      <>
        <T>You’re in. Your friend added you under a different name.</T>
        <NameChoice mine={naming.mine} offered={naming.offered} from="From the invite" value={name} onChange={setName} />
        <Button title="Open the group" onPress={finish} disabled={!name} style={{ marginTop: space.md }} />
      </>
    );
  } else if (!invite) {
    title = error ? 'This invite can’t be used' : title;
    body = error ? <Button title="Try again" variant="secondary" onPress={() => void fetchInvite(token).then(show)} /> : <T muted>Checking who this invite is for…</T>;
  } else if (invite.you) {
    const other = invite.kind === 'person' && invite.members[0]?.id !== invite.you.id ? invite.members[0]?.name : null;
    title = 'You’re already in this group';
    body = (
      <>
        <T>
          You’re in “{invite.group_name}” as {invite.you.name}.
        </T>
        <T style={{ marginTop: space.sm }}>
          {other ? `This invite is only for ${other}. Send it to them instead.` : invite.kind === 'group' ? 'Friends who haven’t joined yet can use this link.' : 'There’s nothing left to do.'}
        </T>
        <Button title="Open the group" onPress={() => open(invite.group_id)} style={{ marginTop: space.md }} />
      </>
    );
  } else if (invite.kind === 'person') {
    const who = invite.members[0];
    const from = inviterName(invite.from_name, 'your friend');
    if (who.status === 'not_you' || notMe) {
      title = `This invite is only for ${who.name}`;
      body = (
        <>
          <T>
            {who.status === 'not_you' ? `You and ${who.name} already share a group, so this one isn’t yours. ` : ''}
            Nothing was changed. Ask {from} for an invite with your name, or for the group link.
          </T>
          {who.status === 'not_you' ? null : <Button title="Go back" variant="ghost" onPress={() => setNotMe(false)} style={{ marginTop: space.sm }} />}
        </>
      );
    } else {
      const mine = selfName(getDb().db);
      title = `This invite is for ${who.name}`;
      body = (
        <>
          <T>
            {inviterName(invite.from_name)} invited {who.name} to “{invite.group_name}”. If you join, {who.name}’s bills and balance there become yours.
          </T>
          {mine && compareSelfName(mine, who.name) === 'ask' ? (
            <T color={t.danger} style={{ marginTop: space.sm }}>
              Your name here is {mine}. If you and {who.name} are two people, don’t join.
            </T>
          ) : null}
          <Button title={`I’m ${who.name}, join`} onPress={() => void join(who.id)} loading={busy} style={{ marginTop: space.md }} />
          <Button title={`I’m not ${who.name}`} variant="ghost" onPress={() => setNotMe(true)} disabled={busy} style={{ marginTop: space.xs }} />
        </>
      );
    }
  } else {
    const from = inviterName(invite.from_name, 'your friend');
    const who = invite.members.find((m) => m.id === picked);
    const anyFree = invite.members.some((m) => m.status === 'free');
    title = 'Which one is you?';
    body = (
      <>
        <T>
          {inviterName(invite.from_name)} shared “{invite.group_name}” with the whole group. {anyFree ? 'Pick your own name.' : 'Everyone on the list has joined.'}
        </T>
        <View accessibilityRole="radiogroup" accessibilityLabel="Members" style={{ marginTop: space.md, gap: space.sm }}>
          {invite.members.map((m) => (
            <RadioRow key={m.id} label={m.name} hint={MEMBER_HINT[m.status]} checked={m.id === picked} disabled={busy || m.status !== 'free'} onPress={() => setPicked(m.id)} />
          ))}
        </View>
        {who ? (
          <T style={{ marginTop: space.md }}>
            {who.name}’s bills and balance in this group become yours, and you can’t switch to another name later.
          </T>
        ) : null}
        {anyFree ? <Button title={who ? `Join as ${who.name}` : 'Join group'} onPress={() => who && void join(who.id)} disabled={!who} loading={busy} style={{ marginTop: space.md }} /> : null}
        <T variant="small" muted style={{ marginTop: space.md }}>
          Your name isn’t here? Ask {from} to add it under the group’s Settings, then open this link again.
        </T>
      </>
    );
  }

  return (
    <>
      <Card>
        <T variant="h3" header style={{ marginBottom: space.sm }}>
          {title}
        </T>
        {body}
      </Card>
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: space.md }}>
          <T color={t.danger}>{error}</T>
        </View>
      ) : null}
    </>
  );
}
