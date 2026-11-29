'use client';

import { useSyncExternalStore } from 'react';

// The URL's fragment as a value that follows `hashchange` (Studio v1.1): Content's list, an entry
// open, and Edit as file live there, so Back, a reload and a link reach each. '' on the server.

function subscribe(change: () => void) {
  window.addEventListener('hashchange', change);
  return () => window.removeEventListener('hashchange', change);
}

/** The fragment, with its "#", as the page's URL has it now. */
export function useHash(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => '',
  );
}

/** Moves to `fragment`: a new history entry, or, with `replace`, in place of the current one. */
export function goToFragment(fragment: string, replace = false): void {
  if (replace) window.location.replace(`#${fragment}`);
  else window.location.hash = fragment;
}
