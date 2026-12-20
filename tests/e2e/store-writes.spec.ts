import { expect, storeWrite, test } from '../harness/fixtures';

// tests/harness/fixtures.ts's storeWrites: a worker's tests share its server and its store, so a
// test that ends with a write to the store still on its way waits for it, then fails, as a write
// that lands after it can move the store under the worker's next test.

test.fail(
  'a test that ends with a write to the store still on its way fails, once the write is done',
  async ({ page }) => {
    await page.goto('/api/health');
    // Held a moment in the browser, so the test ends before the write gets to the server.
    await page.route('**/api/studio/draft.save', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.continue();
    });
    const sent = page.waitForRequest('**/api/studio/draft.save');
    await page.evaluate(() => {
      void fetch('/api/studio/draft.save', { method: 'POST', body: '{}' });
    });
    await sent;
  },
);

test('a test that waits for its write to the store ends clean', async ({ page }) => {
  await page.goto('/api/health');
  const answered = page.waitForResponse('**/api/studio/draft.save');
  await page.evaluate(() => {
    void fetch('/api/studio/draft.save', { method: 'POST', body: '{}' });
  });
  await answered;
});

test("a write to the store is a command: not a query, nor a preview grant's or a session's", () => {
  expect(storeWrite('POST', '/api/studio/draft.save')).toBe(true);
  expect(storeWrite('POST', '/api/studio/draft.applyEdits')).toBe(true);
  expect(storeWrite('GET', '/api/studio/draft.getWorking')).toBe(false);
  expect(storeWrite('HEAD', '/api/studio/draft.getWorking')).toBe(false);
  expect(storeWrite('POST', '/api/studio/preview.grant.revoke')).toBe(false);
  expect(storeWrite('POST', '/api/studio/auth.logout')).toBe(false);
  expect(storeWrite('POST', '/studio/sign-in')).toBe(false);
});
