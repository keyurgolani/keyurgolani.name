import type { APIRequestContext } from '@playwright/test';
import { expect } from '../harness/fixtures';
import { withRscHash } from '../harness/rsc';

// Click to edit's markers (Studio v1.1, §5.4.2; contract 2.2) are a preview render's alone: no
// public page carries one, nor an address or a client island's address prop, in its HTML or in
// its RSC flight (the hydration data a streamed page carries in its scripts too). studio-marks-public.spec.ts reads
// the owner's site, studio-marks-public-demo.spec.ts Demo's sample in every registered
// composition, and lib/marks-reach.test.ts keeps `marks` to the preview routes.

const MARKER = 'data-studio-';

/**
 * An address as a mark names a field, `works[atlas].title`, in quotes: none belongs in a public
 * page's markup or its hydration data. A client island's address prop, even a null or an undefined
 * one (the flight writes "$undefined"), neither (the Phase 3 review's I4, the fix-pass check's N2):
 * a public render passes none.
 */
const ADDRESS =
  /"(?:identity|links|contact|practice|meta|works|evidence|chronology|sections)(?:\.[A-Za-z]+|\[[^\]"\\]{1,80}\])+"/;
const ADDRESS_PROP = /\\?"(?:field|item|nameField)\\?":\s*(?:null|\\?"\$undefined\\?")/;

/** What a public page's text holds that only a preview render may: a marker, an address, an address prop. */
function studioIn(text: string): string | null {
  if (text.includes(MARKER)) return MARKER;
  return ADDRESS.exec(text)?.[0] ?? ADDRESS_PROP.exec(text)?.[0] ?? null;
}

/** The page's HTML and its RSC flight, each 200 and free of a Studio marker or address; the HTML. */
export async function unmarked(request: APIRequestContext, target: string): Promise<string> {
  const page = await request.get(target);
  expect(page.status(), target).toBe(200);
  const html = await page.text();
  expect(studioIn(html), `${target} HTML`).toBeNull();
  const headers = { RSC: '1' };
  const flight = await request.get(await withRscHash(target, headers), { headers });
  expect(flight.status(), `${target} RSC`).toBe(200);
  expect(studioIn(await flight.text()), `${target} RSC`).toBeNull();
  return html;
}

/** The first work page the HTML links, under `base`. */
export function workLink(html: string, base: string): string {
  const found = new RegExp(`href="(${base}/work/[a-z0-9-]+)(?:[?#][^"]*)?"`).exec(html)?.[1];
  expect(found, `a work link under ${base || '/'}`).toBeTruthy();
  return found!;
}
