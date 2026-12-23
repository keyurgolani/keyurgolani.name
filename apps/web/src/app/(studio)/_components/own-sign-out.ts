// This page's own Sign out, when it goes as the native form post (row 88c-RC2): a click before the
// shell's script has run, or before the shell can take it. The page's inline script (late-markup.ts),
// which the HTML parser runs before any chunk, hears every submit on window in the capture phase,
// ahead of React's root, and keeps the last one of a form that posts to auth.logout at
// window[OWN_SIGN_OUT_KEY]. One that something prevented, as the hydrated shell's own Sign out does,
// sent no post. While the post is on its way, the page stays until its answer lands, and its script
// may run meanwhile: a 401 its first reads get then is the post's own doing. The tab is already on
// its way to sign-in as signed out, and leaving for session_ended would abort the post's 303.
//
// The answer may never take the page away: the page's own window.stop(), the reader's Stop or Esc,
// or an answer that never lands, all leave it here with its script running. A page can't tell
// which: the Navigation API's navigate event aborts its signal on a stop, but just the same on
// the history.replaceState Next calls as the shell hydrates, while the post goes on. So the post
// counts for OWN_SIGN_OUT_WAIT_MS, and a page still here then asks the server, once
// (use-owner-studio.ts). Only a 401 says the post signed out: on any other answer, a failure, or
// none within OWN_SIGN_OUT_ASK_MS, the page forgets the post, and claims no sign-out it can't show.
//
// It imports nothing: the inline script names the key, and the owner shell reads it.

/** Where the page's inline script keeps the last submit of a form that posts to auth.logout. */
export const OWN_SIGN_OUT_KEY = 'portfolioStudioSignOut';

/**
 * How long a page waits for its native Sign out's answer to take it away, from the submit, before
 * it asks the server whether the post signed out. The answer is a 303 and the sign-in page's
 * headers, well under a second on a working connection. One slower than this loses nothing: a
 * page the server signed out goes where the post would have.
 */
export const OWN_SIGN_OUT_WAIT_MS = 5_000;

/**
 * How long a page that asked auth.session waits for the answer. studioFetch has no timeout of its
 * own, and a post counted while an ask hangs would hold every 401 for the page's life.
 */
export const OWN_SIGN_OUT_ASK_MS = 5_000;

/** The page's own native Sign out: when it was sent, on the page's clock, and what it chose. */
export interface OwnSignOutPost {
  readonly at: number;
  readonly choice: 'keep' | 'discard';
}

/** Whether `page`'s own Sign out is on its way as the native post: a submit to auth.logout that nothing prevented. */
export function ownSignOutPosted(page: object): boolean {
  const heard: unknown = Reflect.get(page, OWN_SIGN_OUT_KEY);
  return (
    typeof heard === 'object' &&
    heard !== null &&
    (heard as { readonly defaultPrevented?: unknown }).defaultPrevented === false
  );
}

/**
 * `page`'s own native Sign out, as ownSignOutPosted counts it, with its time (the submit's
 * timeStamp, on performance.now()'s clock) and its choice: the form's discard submit, or keep.
 * Null when none was sent.
 */
export function ownSignOutPost(page: object): OwnSignOutPost | null {
  if (!ownSignOutPosted(page)) return null;
  const heard = Reflect.get(page, OWN_SIGN_OUT_KEY) as {
    readonly timeStamp?: unknown;
    readonly submitter?: { readonly name?: unknown; readonly value?: unknown } | null;
  };
  const at = typeof heard.timeStamp === 'number' ? heard.timeStamp : Number.NaN;
  const discard = heard.submitter?.name === 'choice' && heard.submitter.value === 'discard';
  return { at, choice: discard ? 'discard' : 'keep' };
}

/**
 * How long, from `now`, a page still waits for the answer of a post sent `at`: none once
 * OWN_SIGN_OUT_WAIT_MS has passed. A time that isn't on the page's clock, such as an epoch
 * timeStamp, waits the whole of it from now.
 */
export function ownSignOutWaitMs(at: number, now: number): number {
  if (!(at >= 0 && at <= now)) return OWN_SIGN_OUT_WAIT_MS;
  return Math.max(0, at + OWN_SIGN_OUT_WAIT_MS - now);
}

/** Forgets the page's own Sign out: a page back from the back-forward cache is no longer leaving. */
export function forgetOwnSignOut(page: object): void {
  Reflect.deleteProperty(page, OWN_SIGN_OUT_KEY);
}
