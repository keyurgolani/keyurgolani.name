// Locks (Studio v1.1, §5.3.4): a setting the owner locked is kept by Roll and by Looks. Locks
// are a Studio preference kept per browser, never site data, so they're never in the draft.
// Storage can throw (a private window, blocked site data): then they live in the page's own
// state for the tab, and nothing breaks.
import { AXES, type CatalogAxis } from './appearance';

export const LOCKS_KEY = 'studio.locks';

/** What locks keep themselves in: the browser's storage, or Demo's own store over it. */
type LockStore = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * The locks this browser kept under `key` (the owner's, else Demo's own, §5.7): the axes it
 * names, nothing else, and none when it can't say.
 */
export function readLocks(storage: LockStore | null, key = LOCKS_KEY): Set<CatalogAxis> {
  if (!storage) return new Set();
  try {
    const kept: unknown = JSON.parse(storage.getItem(key) ?? '[]');
    if (!Array.isArray(kept)) return new Set();
    return new Set(AXES.filter((axis) => kept.includes(axis)));
  } catch {
    return new Set();
  }
}

/** Keeps `locks` for this browser under `key`, in dock-independent axis order. Never throws. */
export function writeLocks(
  storage: LockStore | null,
  locks: ReadonlySet<CatalogAxis>,
  key = LOCKS_KEY,
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(AXES.filter((axis) => locks.has(axis))));
  } catch {
    // Kept in memory for the tab instead.
  }
}
