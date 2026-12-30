/**
 * One link for the whole group: each friend opens it and picks their own name. Shown while somebody
 * hasn't joined yet, or while a link is on (so it can always be switched off).
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Share } from 'react-native';
import { getTransport } from '../../sync/index';
import { Button, Card, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { claimErrorText, groupInviteMessage, linkEnds } from '../sync/inviteText';
import { confirmAction } from './shared';

export function GroupLinkCard({ groupId, groupName, fromName, canInvite, someoneLeft }: { groupId: string; groupName: string; fromName: string; canInvite: boolean; someoneLeft: boolean }) {
  const t = useTheme();
  /** When the group's link stops working; null when none is on, or we're offline and don't know. */
  const [until, setUntil] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    // Offline, or a group that isn't on the server yet: no link to show.
    const status = canInvite ? getTransport()?.groupInviteStatus(groupId) : undefined;
    status?.then(
      (s) => current && setUntil(s.expires_at),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [groupId, canInvite]);

  const run = async (what: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await what();
    } catch (e) {
      setError(claimErrorText(e, 'That didn’t work. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const share = () => {
    if (!canInvite) return router.push('/account');
    const transport = getTransport();
    if (!transport) return setError('Sync is still starting. Try again in a moment.');
    void run(async () => {
      const link = await transport.createGroupInvite(groupId);
      setUntil(link.expires_at);
      await Share.share({ message: groupInviteMessage(fromName, groupName, link.token, link.expires_at) });
    });
  };

  const switchOff = () =>
    confirmAction('Switch off the group link?', 'Links you’ve already sent stop working. Friends who joined stay in the group.', 'Switch off', () => {
      const transport = getTransport();
      if (transport)
        void run(async () => {
          await transport.revokeGroupInvites(groupId);
          setUntil(null);
        });
    });

  if (!someoneLeft && !until) return null;
  return (
    <Card style={{ marginBottom: space.md }}>
      <T variant="h3">One link for everyone</T>
      <T variant="small" muted style={{ marginTop: space.xs }}>
        {until
          ? `A group link is on until ${linkEnds(until)}. Whoever has it can see the names here and join as one that’s still free.`
          : 'Send it to your group chat. Each friend opens it and picks their own name. It works for 7 days.'}
      </T>
      {someoneLeft ? <Button title={until ? 'Share a group link again' : 'Share group link'} onPress={share} loading={busy} style={{ marginTop: space.md }} /> : null}
      {until ? <Button title="Switch off the group link" variant="ghost" onPress={switchOff} disabled={busy} style={{ marginTop: space.xs }} /> : null}
      {error ? (
        <T color={t.danger} accessibilityLiveRegion="polite" style={{ marginTop: space.sm }}>
          {error}
        </T>
      ) : null}
    </Card>
  );
}
