// This page's own Sign out, when it goes as the native form post (row 88c-RC2): a click before the
// shell's script has run, or before the shell can take it. The page's inline script (late-markup.ts),
// which the HTML parser runs before any chunk, hears every submit on window in the capture phase,
// ahead of React's root, and keeps the last one of a form that posts to auth.logout at
// window[OWN_SIGN_OUT_KEY]. One that something prevented, as the hydrated shell's own Sign out does,
// sent no post. While the post is on its way, the page stays until its answer lands, and its script
// may run meanwhile: a 401 its first reads get then is the post's own doing. The tab is already on
// its way to sign-in as signed out, and leaving for session_ended would abort the post's 303.
//
// It imports nothing: the inline script names the key, and the owner shell reads it.

/** Where the page's inline script keeps the last submit of a form that posts to auth.logout. */
export const OWN_SIGN_OUT_KEY = 'portfolioStudioSignOut';

/** Whether `page`'s own Sign out is on its way as the native post: a submit to auth.logout that nothing prevented. */
export function ownSignOutPosted(page: object): boolean {
  const heard: unknown = Reflect.get(page, OWN_SIGN_OUT_KEY);
  return (
    typeof heard === 'object' &&
    heard !== null &&
    (heard as { readonly defaultPrevented?: unknown }).defaultPrevented === false
  );
}

/** Forgets the page's own Sign out: a page back from the back-forward cache is no longer leaving. */
export function forgetOwnSignOut(page: object): void {
  Reflect.deleteProperty(page, OWN_SIGN_OUT_KEY);
}
