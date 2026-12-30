import { router } from 'expo-router';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { getDb } from '../../db/client';
import { groupCsv } from '../../db/queries/groupReports';
import {
  addMembers,
  archiveGroup,
  deleteGroup,
  GROUP_TYPE_EMOJI,
  removeMember,
  setSimplifyDebts,
  updateGroup,
  type GroupUpdate,
} from '../../db/repo/groups';
import { formatMoney } from '../../domain/money';
import { TRIP_DATES_ERROR_TEXT } from '../../domain/trip';
import { shareTextFile } from '../../lib/share';
import { todayIso } from '../../lib/dates';
import { Avatar, Button, Card, Chip, Field, Row, SectionHeader, T, Toggle } from '../../ui/components';
import { usePeopleColors } from '../../ui/peopleColors';
import { space, useTheme } from '../../ui/theme';
import { confirmAction, SmallButton, type GroupCtx } from './shared';
import { GroupCurrencyRow } from './GroupCurrencyRow';
import { GroupLinkCard } from './GroupLinkCard';
import { inviterName, personInviteMessage } from '../sync/inviteText';
import { useAuth } from '../../sync/auth';
import { getTransport } from '../../sync/index';

const TYPES = ['trip', 'home', 'couple', 'event', 'other'] as const;
type EditableType = (typeof TYPES)[number];
const typeLabel = (ty: EditableType) => `${GROUP_TYPE_EMOJI[ty]} ${ty[0].toUpperCase()}${ty.slice(1)}`;

export function SettingsTab({ ctx }: { ctx: GroupCtx }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const { group, me, people } = ctx;
  const isDirect = group.type === 'direct';
  const [newMember, setNewMember] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [deleteState, setDeleteState] = useState<'idle' | 'confirm'>('idle');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const auth = useAuth();
  const canInvite = auth.configured && !!auth.user && !auth.blocked;
  const [inviting, setInviting] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const fromName = inviterName(people.get(me)?.displayName);
  const someoneLeft = ctx.members.some((m) => m.id !== me && !m.userId);

  // Invite a placeholder member (added by name) to claim their spot with their own account.
  const invite = async (personId: string, toName: string) => {
    if (!canInvite) {
      router.push('/account');
      return;
    }
    const transport = getTransport();
    if (!transport) {
      setInviteError('Sync is still starting. Try again in a moment.');
      return;
    }
    setInviteError(null);
    setInviting(personId);
    try {
      const { token } = await transport.createInvite(group.id, personId);
      await Share.share({ message: personInviteMessage(fromName, toName, group.name, token) });
    } catch (e) {
      setInviteError(`Couldn’t create an invite: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setInviting(null);
    }
  };

  const remove = (personId: string) => {
    const who = people.get(personId)?.displayName ?? 'this person';
    confirmAction(`Remove ${who}?`, 'Past expenses keep their name. You can add them back any time.', 'Remove', () => {
      const res = removeMember(getDb().db, group.id, personId);
      if (res.ok) {
        setMemberError(null);
        return;
      }
      const e = res.error;
      if (e.code === 'NONZERO_BALANCE') {
        const parts = [...e.balances].map(([cur, v]) => (v < 0 ? `owes ${formatMoney(-v, cur)}` : `gets back ${formatMoney(v, cur)}`));
        setMemberError(`${who} still ${parts.join(' and ')} in this group. Settle up first, then remove them.`);
      } else if (e.code === 'IS_SELF') setMemberError('You can’t remove yourself.');
      else setMemberError('Couldn’t remove this member.');
    });
  };

  const exportCsv = async () => {
    setExportError(null);
    try {
      const slug = group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'group';
      await shareTextFile(`hisaab-${slug}-${todayIso()}.csv`, groupCsv(getDb().db, group.id));
    } catch (e) {
      setExportError(e instanceof Error ? e.message : String(e));
    }
  };

  const onDelete = () => {
    setDeleteError(null);
    if (deleteState === 'idle') {
      setDeleteState('confirm');
      return;
    }
    const res = deleteGroup(getDb().db, group.id);
    if (!res.ok) {
      setDeleteState('idle');
      setDeleteError(
        res.error.code === 'NOT_SETTLED'
          ? 'This group still has open balances. Settle up with everyone first, so deleting can’t wipe out money anyone owes.'
          : 'This group no longer exists.',
      );
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/groups');
  };

  return (
    <View>
      {/* key: re-seed the fields when the saved details change (not on unrelated edits like the simplify toggle) */}
      <DetailsForm
        key={[group.name, group.type, group.startOn, group.endOn].join('|')}
        ctx={ctx}
        saved={saved}
        onSaved={() => setSaved(true)}
        onEdit={() => setSaved(false)}
      />

      {!isDirect && (
        <>
          <SectionHeader title={`Members · ${ctx.members.length}`} />
          {auth.configured ? <GroupLinkCard groupId={group.id} groupName={group.name} fromName={fromName} canInvite={canInvite} someoneLeft={someoneLeft} /> : null}
          <Card style={{ paddingVertical: 0 }}>
            {ctx.members.map((m) => (
              <Row
                key={m.id}
                left={<Avatar name={m.displayName} size={36} color={colorOf(m.id)} />}
                title={m.id === me ? `${m.displayName} (you)` : m.displayName}
                subtitle={m.upiVpa ?? 'No UPI ID yet'}
                // Separate buttons rather than a pressable row: a button inside a button is invalid
                // on web and makes screen readers merge the two actions.
                right={
                  <View style={{ flexDirection: 'row', gap: space.xs }}>
                    {m.id !== me && !m.userId && auth.configured ? (
                      <SmallButton
                        title={inviting === m.id ? 'Inviting…' : 'Invite'}
                        accessibilityLabel={`Invite ${m.displayName} to join`}
                        onPress={() => void invite(m.id, m.displayName)}
                      />
                    ) : null}
                    <SmallButton title="Edit" accessibilityLabel={`Edit ${m.displayName}`} onPress={() => router.push(`/person/${m.id}`)} />
                    {m.id === me ? null : (
                      <SmallButton title="Remove" tone="danger" accessibilityLabel={`Remove ${m.displayName}`} onPress={() => remove(m.id)} />
                    )}
                  </View>
                }
              />
            ))}
          </Card>
          {memberError ? (
            <T color={t.danger} style={{ marginTop: space.sm }}>
              {memberError}
            </T>
          ) : null}
          {inviteError ? (
            <T color={t.danger} style={{ marginTop: space.sm }}>
              {inviteError}
            </T>
          ) : null}
          {auth.configured && someoneLeft ? (
            <T variant="small" muted style={{ marginTop: space.sm }}>
              {canInvite
                ? 'Invite next to a name makes a message for that person only.'
                : 'Sign in (Settings → Account & sync) to invite people, so they see this group on their own phone.'}
            </T>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <View style={{ flex: 1 }}>
              <Field placeholder="Add member by name" value={newMember} onChangeText={setNewMember} accessibilityLabel="New member name" />
            </View>
            <Button
              title="Add"
              variant="secondary"
              disabled={!newMember.trim()}
              style={{ height: 48 }}
              onPress={() => {
                addMembers(getDb().db, group.id, [{ displayName: newMember }]);
                setNewMember('');
              }}
            />
          </View>

          <SectionHeader title="Balances" />
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <T variant="h3">Simplify debts</T>
                <T variant="small" muted>
                  Suggest the fewest payments to settle the group.
                </T>
              </View>
              <Toggle accessibilityLabel="Simplify debts" value={group.simplifyDebts} onValueChange={(v) => setSimplifyDebts(getDb().db, group.id, v)} />
            </View>
          </Card>
        </>
      )}

      <SectionHeader title="Your data" />
      <Card style={{ gap: space.sm }}>
        <T variant="small" muted>
          Every expense with each person’s share, plus settle-up payments, as a spreadsheet-ready CSV. Free, always.
        </T>
        <Button title="Export group as CSV" variant="secondary" onPress={exportCsv} />
        {exportError ? <T color={t.danger}>{exportError}</T> : null}
      </Card>

      <SectionHeader title="Manage" />
      <Card style={{ gap: space.sm }}>
        <Button
          title={group.archivedAt ? 'Unarchive group' : 'Archive group'}
          variant="secondary"
          onPress={() => archiveGroup(getDb().db, group.id, !group.archivedAt)}
        />
        <T variant="small" muted>
          {group.archivedAt ? 'Archived groups are hidden from the main list. Balances still count.' : 'Hide a finished group from the list. Nothing is deleted.'}
        </T>
        <Button
          title={deleteState === 'confirm' ? `Tap again to delete “${group.name}”` : 'Delete group'}
          variant={deleteState === 'confirm' ? 'danger' : 'ghost'}
          onPress={onDelete}
          accessibilityLabel={deleteState === 'confirm' ? 'Confirm delete group' : 'Delete group'}
        />
        {deleteState === 'confirm' && (
          <Button title="Cancel" variant="ghost" onPress={() => setDeleteState('idle')} />
        )}
        {deleteError ? <T color={t.danger}>{deleteError}</T> : null}
        <T variant="small" muted>
          Only settled groups can be deleted. Deleted groups disappear from every list and from Insights.
        </T>
      </Card>
    </View>
  );
}

/** Name, type and trip dates. Saved together so there's one audit entry per edit. */
function DetailsForm({ ctx, saved, onSaved, onEdit }: { ctx: GroupCtx; saved: boolean; onSaved: () => void; onEdit: () => void }) {
  const t = useTheme();
  const { group } = ctx;
  const isDirect = group.type === 'direct';
  const [name, setName] = useState(group.name);
  const [type, setType] = useState<EditableType>(isDirect ? 'other' : (group.type as EditableType));
  const [startOn, setStartOn] = useState(group.startOn ?? '');
  const [endOn, setEndOn] = useState(group.endOn ?? '');
  const [error, setError] = useState<string | null>(null);
  const showDates = !isDirect && (type === 'trip' || type === 'event');

  const patch: GroupUpdate = { name };
  if (!isDirect) patch.type = type;
  if (showDates) {
    patch.startOn = startOn.trim() || null;
    patch.endOn = endOn.trim() || null;
  }
  const dirty =
    name.trim() !== group.name ||
    (!isDirect && type !== group.type) ||
    (showDates && ((startOn.trim() || null) !== group.startOn || (endOn.trim() || null) !== group.endOn));

  const save = () => {
    const res = updateGroup(getDb().db, group.id, patch);
    if (res.ok) {
      setError(null);
      onSaved();
      return;
    }
    const e = res.error;
    onEdit();
    setError(
      e.code === 'EMPTY_NAME'
        ? 'Give the group a name.'
        : e.code === 'BAD_DATES'
          ? TRIP_DATES_ERROR_TEXT[e.reason]
          : e.code === 'DIRECT_TYPE'
            ? 'A 1:1 balance can’t become a group.'
            : 'Couldn’t save the changes.',
    );
  };

  return (
    <>
      <SectionHeader title="Group details" />
      <Card>
        <Field
          label={isDirect ? 'Name' : 'Group name'}
          value={name}
          onChangeText={(v) => {
            setName(v);
            onEdit();
          }}
          accessibilityLabel="Group name"
        />
        {!isDirect && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {TYPES.map((ty) => (
              <Chip key={ty} label={typeLabel(ty)} active={type === ty} onPress={() => setType(ty)} />
            ))}
          </View>
        )}
        {showDates && (
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
            <View style={{ flex: 1 }}>
              <Field label="Starts (optional)" placeholder="YYYY-MM-DD" value={startOn} onChangeText={setStartOn} autoCapitalize="none" accessibilityLabel="Start date" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Ends (optional)" placeholder="YYYY-MM-DD" value={endOn} onChangeText={setEndOn} autoCapitalize="none" accessibilityLabel="End date" />
            </View>
          </View>
        )}
        <GroupCurrencyRow group={group} />
        {error ? <T color={t.danger}>{error}</T> : null}
        {saved && !dirty ? <T color={t.owed}>Saved ✓</T> : null}
        <Button title="Save details" disabled={!dirty} onPress={save} style={{ marginTop: space.sm }} />
      </Card>
    </>
  );
}
