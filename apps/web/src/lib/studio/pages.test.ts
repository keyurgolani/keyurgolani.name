import test from 'node:test';
import assert from 'node:assert/strict';
import { followRoute, frameRoute, type PageState } from './pages';

// The owner's frame and its page switch (Studio v1.1, §5.4.2; the fix-pass check's path views):
// Home, Home at its Work section, and the case study the switch opens are the switch's pages;
// any other route the frame goes to itself, a composition's path view or another work's case
// study, is the frame's own page, kept until a page is picked.

const HOME: PageState = { kind: 'home', path: null };

test('a route the frame goes to that none of the three pages is is kept as its own page, and the frame goes back to it', () => {
  const back = followRoute(HOME, '/back-matter', 'atlas');
  assert.deepEqual(back, { kind: 'home', path: '/back-matter' });
  assert.equal(frameRoute(back, 'atlas'), '/back-matter');
  const chapter = followRoute(back, '/chapters/first-job', 'atlas');
  assert.deepEqual(chapter, { kind: 'home', path: '/chapters/first-job' });
  // Another work's case study isn't the one the switch opens: the frame keeps it too.
  assert.deepEqual(followRoute(HOME, '/work/beacon', 'atlas'), {
    kind: 'home',
    path: '/work/beacon',
  });
});

test("Home and the switch's case study are the switch's own pages: the frame's own page ends there", () => {
  const back: PageState = { kind: 'home', path: '/back-matter' };
  assert.deepEqual(followRoute(back, '/', 'atlas'), { kind: 'home', path: null });
  assert.deepEqual(followRoute(back, '/work/atlas', 'atlas'), { kind: 'case', path: null });
  assert.equal(frameRoute({ kind: 'case', path: null }, 'atlas'), '/work/atlas');
  // From the case study, Home by a link is Home; on Home at its Work section, it stays there.
  assert.deepEqual(followRoute({ kind: 'case', path: null }, '/', 'atlas'), {
    kind: 'home',
    path: null,
  });
  assert.deepEqual(followRoute({ kind: 'work', path: null }, '/', 'atlas'), {
    kind: 'work',
    path: null,
  });
  assert.equal(frameRoute({ kind: 'work', path: null }, 'atlas'), '/');
  // With no case study, a case route is a page of the frame's own.
  assert.deepEqual(followRoute(HOME, '/work/atlas', null), { kind: 'home', path: '/work/atlas' });
  assert.equal(frameRoute({ kind: 'case', path: null }, null), '/');
});
