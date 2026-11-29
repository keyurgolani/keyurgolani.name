import { headers } from 'next/headers';
import { requireDeploymentConfig } from '~/server/config-store';
import { servedPage } from '~/server/page-guard';
import { pendingDiscard } from '~/server/pending-discard';
import { announcesSignOut, safeReturnTo, signInStateOf } from '~/server/return-to';
import { AnnounceSignOut } from '../../_components/announce-sign-out';
import { PruneJournal } from '../../_components/prune-journal';
import { SignInForm } from '../../_components/sign-in-form';
import { StudioMark } from '../../_components/split/studio-split';

// /studio/sign-in (#2), outside the Studio shell, under owner only: the
// route table gives it auth.session, which only owner has, so demo and
// read-only answer the unknown-route 404. It renders the state its URL names
// before any script runs, and keeps where the owner was going in the form's
// own returnTo field. A sign-out whose session the store couldn't end names
// the deployment's own idle limit, never a fixed one (row 88b).
// After a sign-out this origin sent here, its script tells Studio's other
// tabs to leave, as a native Sign out has no script of its own to (row 88c-RC2).

export const metadata = { title: 'Sign in · Portfolio Studio' };

type Query = Promise<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined): string | null =>
  typeof value === 'string' ? value : null;

/** Whole seconds left on a rate limit, as auth.login's redirect gives them. */
function seconds(value: string | null): number | null {
  return value !== null && /^\d{1,4}$/.test(value) ? Number(value) : null;
}

async function SignIn({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  const state = signInStateOf(one(query.state));
  return (
    <main className="studio-sign-in">
      {/* Studio's mark, its name the page's heading (Studio v1.1, §5.8). */}
      <div className="studio-sign-in__title">
        <StudioMark />
      </div>
      <p className="studio-sign-in__lede">Sign in with the owner password.</p>
      <SignInForm
        state={state}
        returnTo={safeReturnTo(one(query.returnTo))}
        retryAfter={state === 'rate_limited' ? seconds(one(query.retryAfter)) : null}
        idleMinutes={requireDeploymentConfig().sessionLifetime?.idleMinutes ?? null}
      />
      <PruneJournal pending={await pendingDiscard()} />
      {announcesSignOut(state, (await headers()).get('sec-fetch-site')) ? (
        <AnnounceSignOut />
      ) : null}
    </main>
  );
}

export default servedPage('/studio/sign-in', SignIn);
