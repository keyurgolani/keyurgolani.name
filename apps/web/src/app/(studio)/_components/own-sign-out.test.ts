import test from 'node:test';
import assert from 'node:assert/strict';
import {
  forgetOwnSignOut,
  OWN_SIGN_OUT_KEY,
  OWN_SIGN_OUT_WAIT_MS,
  ownSignOutPost,
  ownSignOutWaitMs,
} from './own-sign-out';

/** A page whose inline script kept `submit`, as late-markup.ts's listener does. */
const pageWith = (submit: object | undefined): Record<string, unknown> =>
  submit === undefined ? {} : { [OWN_SIGN_OUT_KEY]: submit };

test("the page's own native Sign out carries its submit's time and the form's choice: discard from the discard submit alone, keep otherwise (row 88c-RC2)", () => {
  assert.equal(ownSignOutPost(pageWith(undefined)), null, 'none sent');
  assert.equal(
    ownSignOutPost(pageWith({ defaultPrevented: true, timeStamp: 10, submitter: null })),
    null,
    "the hydrated shell's own Sign out prevented its submit: no post",
  );
  assert.deepEqual(
    ownSignOutPost(pageWith({ defaultPrevented: false, timeStamp: 1234.5, submitter: {} })),
    { at: 1234.5, choice: 'keep' },
    'Sign out keeps',
  );
  assert.deepEqual(
    ownSignOutPost(
      pageWith({
        defaultPrevented: false,
        timeStamp: 7,
        submitter: { name: 'choice', value: 'discard' },
      }),
    ),
    { at: 7, choice: 'discard' },
    'Discard unsaved changes and sign out discards',
  );
  assert.equal(
    ownSignOutPost(
      pageWith({
        defaultPrevented: false,
        timeStamp: 7,
        submitter: { name: 'x', value: 'discard' },
      }),
    )?.choice,
    'keep',
    'another field named discard is no choice',
  );
  assert.equal(
    ownSignOutPost(pageWith({ defaultPrevented: false, submitter: null }))?.choice,
    'keep',
    'a submit with no submitter, as requestSubmit() without one sends, keeps',
  );
  assert.ok(
    Number.isNaN(ownSignOutPost(pageWith({ defaultPrevented: false }))!.at),
    'no timeStamp: no time on the page clock',
  );
  const page = pageWith({ defaultPrevented: false, timeStamp: 1 });
  forgetOwnSignOut(page);
  assert.equal(ownSignOutPost(page), null, 'forgotten, as a page back from the cache is');
});

test("a page waits OWN_SIGN_OUT_WAIT_MS from its submit for the post's answer, then not at all; a time off the page's clock waits the whole bound from now (row 88c-RC2)", () => {
  assert.equal(OWN_SIGN_OUT_WAIT_MS, 5_000);
  assert.equal(ownSignOutWaitMs(1_000, 1_000), OWN_SIGN_OUT_WAIT_MS, 'just sent');
  assert.equal(ownSignOutWaitMs(1_000, 2_500), 3_500, 'part way');
  assert.equal(ownSignOutWaitMs(1_000, 6_000), 0, 'the bound, exactly');
  assert.equal(
    ownSignOutWaitMs(1_000, 60_000),
    0,
    'long past: a shell that hydrated late asks at once',
  );
  assert.equal(ownSignOutWaitMs(0, 0), OWN_SIGN_OUT_WAIT_MS, 'at the time origin');
  // An epoch timeStamp would be far ahead of performance.now(), and a timer that long fires at once.
  assert.equal(ownSignOutWaitMs(1_766_400_000_000, 2_000), OWN_SIGN_OUT_WAIT_MS, 'ahead of now');
  assert.equal(ownSignOutWaitMs(-1, 2_000), OWN_SIGN_OUT_WAIT_MS, 'before the time origin');
  assert.equal(ownSignOutWaitMs(Number.NaN, 2_000), OWN_SIGN_OUT_WAIT_MS, 'no time at all');
});
