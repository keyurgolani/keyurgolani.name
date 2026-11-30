import type { APIRequestContext } from '@playwright/test';
import { expect } from '../harness/fixtures';
import { withRscHash } from '../harness/rsc';

// Click to edit's markers (Studio v1.1, §5.4.2; contract 2.2) are a preview render's alone: no
// public page carries one, in its HTML or in its RSC flight. studio-marks-public.spec.ts reads
// the owner's site, studio-marks-public-demo.spec.ts Demo's sample in every registered
// composition, and lib/marks-reach.test.ts keeps `marks` to the preview routes.

const MARKER = 'data-studio-';

/** The page's HTML and its RSC flight, each 200 and free of a Studio marker; the HTML. */
export async function unmarked(request: APIRequestContext, target: string): Promise<string> {
  const page = await request.get(target);
  expect(page.status(), target).toBe(200);
  const html = await page.text();
  expect(html.includes(MARKER), `${target} HTML`).toBe(false);
  const headers = { RSC: '1' };
  const flight = await request.get(await withRscHash(target, headers), { headers });
  expect(flight.status(), `${target} RSC`).toBe(200);
  expect((await flight.text()).includes(MARKER), `${target} RSC`).toBe(false);
  return html;
}

/** The first work page the HTML links, under `base`. */
export function workLink(html: string, base: string): string {
  const found = new RegExp(`href="(${base}/work/[a-z0-9-]+)"`).exec(html)?.[1];
  expect(found, `a work link under ${base || '/'}`).toBeTruthy();
  return found!;
}
