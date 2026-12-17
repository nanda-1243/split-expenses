/** Human wording for sync state (pure, unit-tested). */
import type { SyncStatus } from '../../sync/protocol';

export function relativeTime(iso: string, nowMs: number): string {
  const ms = nowMs - Date.parse(iso);
  if (!Number.isFinite(ms)) return 'a while ago';
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

const changes = (n: number) => `${n} change${n === 1 ? '' : 's'}`;

/** One line for the current state, most important first. */
export function syncStatusLine(s: SyncStatus, nowMs: number): string {
  if (s.phase === 'disabled') return 'Sync is off';
  if (s.phase === 'signed_out') return 'Signed out';
  if (s.phase === 'syncing') return 'Syncing…';
  if (s.rejected > 0) return `${changes(s.rejected)} couldn’t sync`;
  if (s.phase === 'error') return s.pending > 0 ? `Offline · ${changes(s.pending)} waiting` : 'Couldn’t reach the server';
  if (s.pending > 0) return `${changes(s.pending)} waiting to sync`;
  return s.lastSyncedAt ? `Synced ${relativeTime(s.lastSyncedAt, nowMs)}` : 'Not synced yet';
}

/** Subtitle for the "Account & sync" row in Settings. */
export function accountSubtitle(a: { configured: boolean; signedIn: boolean; blocked: boolean; email: string | null }, s: SyncStatus, nowMs: number): string {
  if (!a.configured) return 'Off · everything stays on this phone';
  if (!a.signedIn) return 'Sign in to back up and share groups with friends';
  if (a.blocked) return 'Signed in with a different account: tap to fix';
  return `${a.email ?? 'Signed in'} · ${syncStatusLine(s, nowMs)}`;
}
