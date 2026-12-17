/**
 * Change notifications. Every repository write calls emitChange(); the UI's
 * useDbQuery hook re-runs its loader. Sync (M2) emits after applying a pull.
 * Plain JS (no React Native imports) so tests can use the repos directly.
 */
type Listener = (tables: string[]) => void;
const listeners = new Set<Listener>();
let version = 0;

export function emitChange(...tables: string[]) {
  version++;
  for (const l of listeners) l(tables);
}
export function subscribeChanges(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
export const dbVersion = () => version;
