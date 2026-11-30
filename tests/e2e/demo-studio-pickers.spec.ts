import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { DEMO_APP } from '../harness/profile-matrix';
import { checkedIn, DEMO_FRAME, openTask, pick, picker, reveal } from '../harness/studio-tasks';

// Demo Studio's grown pickers (P-5 slice 3, the round 5b mockups): the typography picker's
// web fonts as stills, Studio's own hashed images, painted in its ink, so Studio's document
// never loads a web font; hover previews nothing but scheme and mode, so pointing at a type
// option fetches nothing; and the stills keep their 1:1 size when the reader doubles the text
// (A N-7), with nothing cut (WCAG 1.4.4). The phone sheet's height is checked against the snap
// table it names, measured from the page, never from the value it was set from (item 7).

const DEMO = { type: 'profile', description: 'demo' };
const STUDIO = { type: 'route', description: '/studio' };

test.use({ appOptions: DEMO_APP });

const previewPane = (page: Page) => page.getByRole('region', { name: 'Preview', exact: true });
const types = (page: Page) => picker(page, 'Typography');

async function open(page: Page): Promise<void> {
  const response = await page.goto('/studio');
  expect(response?.status()).toBe(200);
  await openTask(page, 'Appearance');
  await expect(
    page.getByRole('button', { name: 'Reset demo', includeHidden: true }).first(),
  ).toBeAttached();
}

/** Every font request from now on, by URL, in Studio's document or any frame. */
function fontRequests(page: Page): string[] {
  const seen: string[] = [];
  page.context().on('request', (request) => {
    if (request.resourceType() === 'font' || /\.woff2?(?:$|\?)/.test(request.url())) {
      seen.push(request.url());
    }
  });
  return seen;
}

test(
  'pointing at a type option or a design language changes nothing and fetches no font; only a click commits, and the frame loads its fonts then',
  { annotation: [STUDIO, DEMO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const iframe = previewPane(page).locator(DEMO_FRAME);
    await expect(iframe).toHaveAttribute('src', /^\/sample\?/);
    const src = await iframe.getAttribute('src');
    const fonts = fontRequests(page);
    const group = types(page);
    await reveal(group);
    const chosen = await checkedIn(group);
    const target = await group
      .locator('label[data-option]:has(img.studio-still)')
      .evaluateAll(
        (labels, current) =>
          labels.map((label) => label.getAttribute('data-option')).find((id) => id !== current),
        chosen,
      );
    const option = group.locator(`label[data-option="${target}"]`);
    await option.scrollIntoViewIfNeeded();
    await option.hover();
    await page.waitForTimeout(400);
    expect(await checkedIn(group)).toBe(chosen);
    expect(await iframe.getAttribute('src')).toBe(src);
    await expect(page.locator('.studio-dock-shell__intent')).toHaveCount(0);
    const languages = picker(page, 'Design language');
    await reveal(languages);
    await languages.locator('label[data-option]:not(:has(> input:checked))').first().hover();
    await page.waitForTimeout(400);
    expect(await iframe.getAttribute('src')).toBe(src);
    expect(fonts).toEqual([]);
    await reveal(group);
    await pick(group, target!);
    // The sample frame takes the pack over its channel, in the same document (DEM-2), and only
    // now loads its fonts.
    const frame = await (await iframe.elementHandle())!.contentFrame();
    await expect(frame!.locator('[data-variant]').first()).toHaveAttribute(
      'data-typography',
      target!,
    );
    await expect.poll(() => fonts.length).toBeGreaterThan(0);
  },
);
