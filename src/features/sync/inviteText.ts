/** Invite wording (pure, unit-tested). */
import { format, parseISO } from 'date-fns';
import { INVITE_SCHEME_PREFIX } from '../../sync/protocol';
import { isRealName } from '../profile/selfName';

export function inviteLink(token: string): string {
  return `${INVITE_SCHEME_PREFIX}${encodeURIComponent(token)}`;
}

/** The sender's name, or `fallback` for a phone set up without a name, whose owner is called "You". */
export function inviterName(name: string | null | undefined, fallback = 'A friend'): string {
  return name && isRealName(name) ? name.trim() : fallback;
}

/** The last day a link works, as a short date. */
export const linkEnds = (expiresAt: string): string => format(parseISO(expiresAt), 'd MMM');

/** Many chat apps don't make hisaab:// links tappable, so both messages also say how to paste it. */
const PASTE_HELP = 'Link not opening? Copy this whole message, then in Hisaab open Groups → Join with an invite and paste it.';

/** One person's invite. It names them, so a message that lands in the wrong chat explains itself. */
export function personInviteMessage(fromName: string, toName: string, groupName: string, token: string): string {
  return [
    `Hi ${toName}! ${fromName} invited you to “${groupName}” on Hisaab, to see and settle your balance.`,
    `This invite is only for ${toName} and works once. If you’re not ${toName}, please don’t use it.`,
    inviteLink(token),
    PASTE_HELP,
  ].join('\n\n');
}

/** The group's link: one message for the whole group chat. */
export function groupInviteMessage(fromName: string, groupName: string, token: string, expiresAt: string): string {
  return [
    `${fromName} shared “${groupName}” on Hisaab with everyone in the group, to see and settle your balance.`,
    `This link is for the whole group. Open it, sign in and pick your own name. It works until ${linkEnds(expiresAt)}.`,
    inviteLink(token),
    `${PASTE_HELP} If Hisaab says the link isn’t valid, update the app and try again.`,
  ].join('\n\n');
}

/** The invite token in whatever was pasted: the whole message, just the link, or the bare code. */
export function parseInvite(text: string): string | null {
  // Our own link first: a group or a person can be called anything, "?t=" included.
  const link = /hisaab:\/\/join\?t=([^\s&]+)/i.exec(text) ?? /[?&]t=([^\s&]+)/.exec(text);
  if (link) {
    try {
      return decodeURIComponent(link[1]);
    } catch {
      return null;
    }
  }
  const bare = text.trim();
  return /^[A-Za-z0-9_-]{30,}$/.test(bare) ? bare : null;
}

/** Map a failed preview or claim to something a person can act on. */
export function claimErrorText(e: unknown, otherwise = 'Couldn’t join right now. Please try again.'): string {
  const raw =
    e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  const msg = raw.toLowerCase();
  if (msg.includes('already_member')) return 'You’re already in this group, so you can’t join it as someone else. Nothing was changed.';
  if (msg.includes('someone_else')) return 'That’s someone else: you two already share a group. Nothing was changed.';
  if (msg.includes('taken')) return 'Someone has already joined with this name. If it’s yours, ask your friend who that was.';
  if (msg.includes('name_gone')) return 'That name isn’t in the group any more. Pick another, or ask your friend to add you.';
  if (msg.includes('revoked')) return 'This group link was switched off. Ask your friend to send a new one.';
  if (msg.includes('expired')) return 'This invite has expired. Ask your friend to send a new one.';
  if (msg.includes('used') || msg.includes('claimed')) return 'This invite was already used. If that wasn’t you, ask your friend to send a new one.';
  if (msg.includes('invalid') || msg.includes('not found') || msg.includes('no invite')) return 'This invite link isn’t valid. Check you opened the whole link.';
  if (msg.includes('fetch') || msg.includes('network')) return 'Can’t reach the server. Check your connection and try again.';
  return otherwise;
}
