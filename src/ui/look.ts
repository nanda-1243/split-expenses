/**
 * Which look the app wears. Kept on this phone (settings.look), never synced.
 * No React Native import, so tests can use it.
 */
import { emitChange } from '../db/events';
import { getSetting, setSetting } from '../db/repo/common';
import type { AppDB } from '../db/types';

export const LOOKS = ['bahi', 'station', 'faces', 'silent', 'minimal', 'office', 'classic'] as const;
export type Look = (typeof LOOKS)[number];
export const DEFAULT_LOOK: Look = 'bahi';

export const LOOK_INFO: Record<Look, { name: string; line: string }> = {
  bahi: { name: 'Bahi khata', line: 'The red cloth account book: stitching, ruled lines, blue ink.' },
  station: { name: 'Station board', line: 'Railway-sign yellow, big black numbers, bills along a route.' },
  faces: { name: 'Faces', line: 'Clean and modern. Everyone gets a colour, trips get a cover.' },
  silent: { name: 'Silent', line: 'A foggy morning: soft shapes, thin numbers, nothing shouts.' },
  minimal: { name: 'Minimal', line: 'Black on white and lots of space. Only what you owe has colour.' },
  office: { name: 'Professional', line: 'A clear bank statement: navy, white sheets, neat columns.' },
  classic: { name: 'Classic', line: 'Fine old stationery: book type, bottle green and a little gold.' },
};

const KEY = 'look';
let current: Look = DEFAULT_LOOK;
const listeners = new Set<() => void>();

const isLook = (v: unknown): v is Look => LOOKS.includes(v as Look);

/** Call once the database is open. */
export function loadLook(db: AppDB): void {
  const v = getSetting(db, KEY);
  apply(isLook(v) ? v : DEFAULT_LOOK);
}

/** Has this phone's owner ever picked one? (The Home card offers the choice until then.) */
export const hasChosenLook = (db: AppDB): boolean => isLook(getSetting(db, KEY));

export function chooseLook(db: AppDB, look: Look): void {
  setSetting(db, KEY, look);
  apply(look);
  emitChange('settings');
}

function apply(look: Look) {
  if (look === current) return;
  current = look;
  listeners.forEach((l) => l());
}

export const getLook = () => current;
export function subscribeLook(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
