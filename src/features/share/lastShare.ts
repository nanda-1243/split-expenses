/**
 * The most recent share, kept in memory for the /shared screen (route params stay small; the
 * shared text can be long and is only needed to show what wasn't understood).
 */
import type { ShareIngestResult, SharedPayload } from './ingest';

let last: { payload: SharedPayload; result: ShareIngestResult } | null = null;

export function setLastShare(payload: SharedPayload, result: ShareIngestResult): void {
  last = { payload, result };
}

export function getLastShare(): { payload: SharedPayload; result: ShareIngestResult } | null {
  return last;
}
