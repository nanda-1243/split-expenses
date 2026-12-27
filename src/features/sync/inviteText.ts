/** Invite wording (pure, unit-tested). */
import { INVITE_SCHEME_PREFIX } from '../../sync/protocol';

export function inviteLink(token: string): string {
  return `${INVITE_SCHEME_PREFIX}${encodeURIComponent(token)}`;
}

/** Many chat apps don't make hisaab:// links tappable, so the message also says how to paste it. */
export function inviteMessage(fromName: string, groupName: string, token: string): string {
  return [
    `${fromName} added you to “${groupName}” on Hisaab. Join to see and settle your balance:`,
    inviteLink(token),
    'Link not opening? Copy this whole message, then in Hisaab open Groups → Join with an invite and paste it.',
  ].join('\n\n');
}

/** The invite token in whatever was pasted: the whole message, just the link, or the bare code. */
export function parseInvite(text: string): string | null {
  const link = /[?&]t=([^\s&]+)/.exec(text);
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

/** Map a claim_invite failure to something a person can act on. */
export function claimErrorText(e: unknown): string {
  const raw =
    e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  const msg = raw.toLowerCase();
  if (msg.includes('expired')) return 'This invite has expired. Ask your friend to send a new one.';
  if (msg.includes('used') || msg.includes('claimed')) return 'This invite was already used. If that wasn’t you, ask your friend to send a new one.';
  if (msg.includes('invalid') || msg.includes('not found') || msg.includes('no invite')) return 'This invite link isn’t valid. Check you opened the whole link.';
  if (msg.includes('fetch') || msg.includes('network')) return 'Can’t reach the server. Check your connection and try again.';
  return 'Couldn’t join right now. Please try again.';
}
