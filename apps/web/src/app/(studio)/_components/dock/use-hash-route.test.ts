import test from 'node:test';
import assert from 'node:assert/strict';
import { currentFragment } from './use-hash-route';

// The dock's routes live in the URL's fragment; a `task` query stands in for it while the URL has
// none, as #11's quality cells and links from outside Studio carry one (Phase 4, B2).

test('the fragment wins, and with none a task query stands in for it, an entry or Edit as file included', () => {
  assert.equal(currentFragment({ hash: '#content/you', search: '?task=history' }), '#content/you');
  assert.equal(currentFragment({ hash: '', search: '?task=content/you' }), '#content/you');
  assert.equal(currentFragment({ hash: '', search: '?task=content%2Ffile' }), '#content/file');
  assert.equal(currentFragment({ hash: '', search: '' }), '');
  assert.equal(currentFragment({ hash: '', search: '?other=1' }), '');
});
