'use client';

import { useSyncExternalStore } from 'react';

// The URL's fragment as a value that follows `hashchange` (Studio v1.1): Content's list, an entry
// open, and Edit as file live there, so Back, a reload and a link reach each. '' on the server.
// With no fragment, a `task` query stands in for it, as it does for the section: a link from
// outside Studio, or #11's quality cells, which a server never hands a fragment (Phase 4, B2).

function subscribe(change: () => void) {
  window.addEventListener('hashchange', change);
  return () => window.removeEventListener('hashchange', change);
}

/** The fragment, with its "#", as the page's URL has it now, or its `task` query's in its place. */
export function currentFragment(location: {
  readonly hash: string;
  readonly search: string;
}): string {
  if (location.hash !== '') return location.hash;
  const task = new URLSearchParams(location.search).get('task');
  return task ? `#${task}` : '';
}

/** The fragment, with its "#", as the page's URL has it now (currentFragment). */
export function useHash(): string {
  return useSyncExternalStore(
    subscribe,
    () => currentFragment(window.location),
    () => '',
  );
}

/** Moves to `fragment`: a new history entry, or, with `replace`, in place of the current one. */
export function goToFragment(fragment: string, replace = false): void {
  if (replace) window.location.replace(`#${fragment}`);
  else window.location.hash = fragment;
}
