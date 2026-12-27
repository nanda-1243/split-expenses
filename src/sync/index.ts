/**
 * App-wide sync singleton. Public API (everything else in src/sync is internal):
 *
 *   configureSync({ transportFactory, hooks? })  once at startup. The factory returns a SyncTransport
 *                                               for the current session, or null when signed out.
 *   startSync() / stopSync()                     start/stop the scheduler (idempotent).
 *   syncNow(): Promise<SyncStatus>               run now (or join the run in flight + one follow-up).
 *                                               Never rejects: failures land in status.lastError.
 *   getTransport()                               the current session's transport (invites), or null.
 *   getSyncStatus() / subscribeSyncStatus(l) / useSyncStatus()
 *
 * Scheduler: sync on start, when the app returns to the foreground, 2 s after local writes
 * (debounced; changes emitted by sync itself are ignored), and every 60 s while in the foreground.
 * Runs never overlap. Failures back off exponentially from 5 s to 5 min.
 * The account this device is bound to is settings.sync_user_id (set at sign-in by ./account).
 */
import { useSyncExternalStore } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { getDb, isDbReady } from '../db/client';
import { emitChange, subscribeChanges } from '../db/events';
import { getSetting, setSetting } from '../db/repo/common';
import { createSyncEngine, pendingCount } from './engine';
import { SYNC_KEYS, type SyncHooks, type SyncStatus, type SyncTransport } from './protocol';

export type { SyncStatus } from './protocol';

export interface SyncConfig {
  transportFactory: () => SyncTransport | null;
  hooks?: SyncHooks;
}

const DEBOUNCE_MS = 2_000;
const INTERVAL_MS = 60_000;
const BACKOFF_MIN_MS = 5_000;
const BACKOFF_MAX_MS = 5 * 60_000;

let config: SyncConfig | null = null;
let status: SyncStatus = { phase: 'disabled', lastSyncedAt: null, pending: 0, rejected: 0, lastError: null };
const statusListeners = new Set<() => void>();

let started = false;
let running: Promise<void> | null = null;
let followUp = false;
let failures = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let interval: ReturnType<typeof setInterval> | null = null;
let unsubChanges: (() => void) | null = null;
let appStateSub: { remove(): void } | null = null;
/** True while sync itself emits change events, so they don't schedule another sync. */
let applyingRemote = false;

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  statusListeners.forEach((l) => l());
}

function localPending(): number {
  return isDbReady() ? pendingCount(getDb().db) : 0;
}

function idlePhase(): SyncStatus['phase'] {
  if (!config) return 'disabled';
  return config.transportFactory() ? 'idle' : 'signed_out';
}

function schedule(delayMs: number) {
  if (!started) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, delayMs);
}

async function runOnce(): Promise<void> {
  const transport = config?.transportFactory() ?? null;
  if (!config || !transport || !isDbReady()) {
    setStatus({ phase: config ? 'signed_out' : 'disabled', pending: localPending() });
    return;
  }
  const { db } = getDb();
  const userId = getSetting(db, SYNC_KEYS.userId);
  if (!userId) {
    setStatus({ phase: 'signed_out', pending: localPending() });
    return;
  }
  setStatus({ phase: 'syncing' });
  try {
    const engine = createSyncEngine({
      db,
      transport,
      userId,
      hooks: config.hooks,
      emit: (tables) => {
        applyingRemote = true;
        try {
          emitChange(...tables);
        } finally {
          applyingRemote = false;
        }
      },
    });
    const report = await engine.syncOnce();
    failures = 0;
    const lastError = report.rejected ? `${report.rejected} change(s) were refused by the server: ${report.rejectedErrors[0] ?? ''}` : null;
    setSetting(db, SYNC_KEYS.lastError, lastError ?? '');
    setStatus({
      phase: 'idle',
      lastSyncedAt: getSetting(db, SYNC_KEYS.lastSyncedAt) ?? null,
      pending: engine.pendingCount(),
      rejected: report.rejected,
      lastError,
    });
  } catch (e) {
    failures++;
    const message = e instanceof Error ? e.message : String(e);
    setSetting(db, SYNC_KEYS.lastError, message);
    setStatus({ phase: 'error', lastError: message, pending: localPending() });
    schedule(Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** (failures - 1)));
  }
}

/** Run a sync now. If one is running, wait for it plus exactly one follow-up run. */
export function syncNow(): Promise<SyncStatus> {
  if (running) {
    followUp = true; // the running loop picks this up before it resolves
    return running.then(() => status);
  }
  const loop = async () => {
    do {
      followUp = false;
      await runOnce();
    } while (followUp);
  };
  running = loop().finally(() => {
    running = null;
  });
  return running.then(() => status);
}

export function configureSync(c: SyncConfig) {
  config = c;
  const lastSyncedAt = isDbReady() ? (getSetting(getDb().db, SYNC_KEYS.lastSyncedAt) ?? null) : null;
  setStatus({ phase: idlePhase(), lastSyncedAt, pending: localPending() });
}

export function getTransport(): SyncTransport | null {
  return config?.transportFactory() ?? null;
}

export function startSync() {
  if (started) return;
  started = true;
  unsubChanges = subscribeChanges(() => {
    if (applyingRemote) return;
    setStatus({ pending: localPending() });
    schedule(DEBOUNCE_MS);
  });
  const onAppState = (s: AppStateStatus) => {
    if (s === 'active') {
      schedule(0);
      if (!interval) interval = setInterval(() => void syncNow(), INTERVAL_MS);
    } else if (interval) {
      clearInterval(interval);
      interval = null;
    }
  };
  appStateSub = AppState.addEventListener('change', onAppState);
  onAppState((AppState.currentState as AppStateStatus | null) ?? 'active');
}

export function stopSync() {
  started = false;
  if (timer) clearTimeout(timer);
  if (interval) clearInterval(interval);
  timer = null;
  interval = null;
  unsubChanges?.();
  unsubChanges = null;
  appStateSub?.remove();
  appStateSub = null;
  failures = 0;
  setStatus({ phase: idlePhase(), pending: localPending() });
}

/** Resolves once no sync is running (and drops a queued follow-up). Call after stopSync(). */
export function whenSyncIdle(): Promise<void> {
  followUp = false;
  return running ?? Promise.resolve();
}

export const getSyncStatus = () => status;

export function subscribeSyncStatus(l: () => void): () => void {
  statusListeners.add(l);
  return () => statusListeners.delete(l);
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribeSyncStatus, getSyncStatus, getSyncStatus);
}
