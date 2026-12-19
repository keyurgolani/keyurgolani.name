import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolvePortfolioView, type PublicView } from '@portfolio/schema';
import { readPair, readUnitFiles } from '@portfolio/schema/node';
import { buildRenderInput, FIRST_PARTY_PINS } from '@portfolio/variant-contract';
import { parseFieldAddress } from '@portfolio/variant-contract/field-address';
import { CONTRACT_FIXTURES } from '@portfolio/variant-contract/node';
// The registry loads the variant packages, which need React's client build (a .test.tsx file).
import { variantLoader } from '~/lib/variant-loaders';
import { REGISTRY } from '~/lib/variants';
import { fieldMarkers } from './mark-sweep';

// A marker's address is where its words are written (Studio v1.1, §5.4.2; the Phase 3 review's
// C1): a Done there changes the very element clicked, and show at once never differs from the
// reload. The sweep can't see a wrong address that holds the same words, so this test edits
// each link label a home page marks, renders again, and holds every element that carried that
// address to the new words. It runs on the `complete` fixture made to overlap: the owner's first
// link held by the contact record's links too, a call to action whose action is that link, and
// that link's words on links to other places (a contact link, an action, the hero's first), and
// an email action's words on the hero's first.

Object.assign(globalThis, { React });

const COMPLETE = CONTRACT_FIXTURES.find((fixture) => fixture.name === 'complete')!;
const DIR = COMPLETE.files.portfolio.replace(/\/portfolio\.yml$/, '');
type Portfolio = Parameters<typeof resolvePortfolioView>[0]['portfolio'];

/** The fixture's pair with `change` made to a copy of its portfolio. */
function pairWith(change: (portfolio: Portfolio) => void) {
  const read = readPair(COMPLETE.files);
  assert.ok(read.ok, 'complete reads');
  const pair = structuredClone(read.pair);
  change(pair.portfolio);
  return pair;
}

/** The overlaps the review found: a link both lists hold, and actions the same as a link. */
const OVERLAPS: ReadonlyArray<readonly [string, (portfolio: Portfolio) => void]> = [
  [
    'a link both lists hold',
    (portfolio) => {
      const shared = portfolio.links![0]!;
      portfolio.contact = {
        ...portfolio.contact,
        links: [...(portfolio.contact?.links ?? []), structuredClone(shared)],
      };
    },
  ],
  [
    "a call to action's actions the same as a link",
    (portfolio) => {
      const shared = portfolio.links![0]!;
      for (const section of portfolio.sections ?? []) {
        if (section.kind === 'cta')
          section.primaryAction = { ...structuredClone(shared), label: shared.label! };
      }
    },
  ],
  [
    'the same words on links to other places',
    (portfolio) => {
      const label = portfolio.links![0]!.label!;
      portfolio.contact = {
        ...portfolio.contact,
        links: [
          ...(portfolio.contact?.links ?? []),
          { platform: 'website', url: 'https://elsewhere.rowan.test/', label },
        ],
      };
      for (const section of portfolio.sections ?? []) {
        if (section.kind === 'cta')
          section.primaryAction = { url: 'https://another.rowan.test/', label };
        if (section.kind === 'hero' && section.ctas?.[0])
          section.ctas = [{ ...section.ctas[0], label }, ...section.ctas.slice(1)];
      }
    },
  ],
  [
    "an email action's words on another link",
    (portfolio) => {
      const label = 'Write to me';
      for (const section of portfolio.sections ?? []) {
        if (section.kind === 'cta')
          section.secondaryAction = {
            platform: 'email',
            url: `mailto:${portfolio.identity.email}`,
            label,
          };
        if (section.kind === 'hero' && section.ctas?.[0])
          section.ctas = [{ ...section.ctas[0], label }, ...section.ctas.slice(1)];
      }
    },
  ],
];

/** A link's words, where the footer and the contact panels show them. */
const LINK_WORDS =
  /^(?:contact\.)?links\[\d+\]\.(?:label|platform)$|^sections\[[^\]]+\]\.(?:primaryAction|secondaryAction|ctas\[\d+\])\.(?:label|platform)$/;

/** Sets the value at `address`: records and sections by id, every other list by index. */
function setAt(portfolio: Portfolio, address: string, value: string) {
  const segments = parseFieldAddress(address);
  assert.ok(segments, address);
  let at: unknown = portfolio;
  for (const segment of segments.slice(0, -1)) {
    at =
      Array.isArray(at) && typeof segment === 'string'
        ? at.find((each: { id?: string }) => each.id === segment)
        : (at as Record<string | number, unknown>)[segment];
    assert.ok(at, address);
  }
  (at as Record<string | number, unknown>)[segments.at(-1)!] = value;
}

const { snapshots, media } = readUnitFiles(DIR);
const viewOf = (pair: ReturnType<typeof pairWith>): PublicView =>
  resolvePortfolioView(pair, { snapshots, ...(media ? { media } : {}) }, { mediaBase: '/media' });

test("a link's marker names where its words are written: each link label a home page marks, changed there, changes every element that carried its address, with the link lists and a call to action overlapping (the Phase 3 review's C1)", async () => {
  const failures: string[] = [];
  for (const id of Object.keys(FIRST_PARTY_PINS).sort()) {
    const manifest = REGISTRY.find((entry) => entry.manifest.id === id)!.manifest;
    const Variant = (await variantLoader(id)()).default;
    const home = (view: PublicView) =>
      fieldMarkers(
        renderToStaticMarkup(
          <Variant
            input={buildRenderInput({
              view,
              manifest,
              route: { route: 'home' },
              basePath: '',
              origin: 'https://rowan.test',
              requestTime: '2026-01-01T00:00:00Z',
              marks: true,
            })}
          />,
        ),
      );
    for (const [name, overlap] of OVERLAPS) {
      const before = home(viewOf(pairWith(overlap)));
      const addresses = [...new Set(before.map(({ address }) => address))].filter((address) =>
        LINK_WORDS.test(address),
      );
      for (const [n, address] of addresses.entries()) {
        const words = `Edited link ${n + 1}`;
        const after = home(
          viewOf(
            pairWith((portfolio) => {
              overlap(portfolio);
              setAt(portfolio, address, words);
            }),
          ),
        );
        if (after.length !== before.length) {
          failures.push(
            `${id}, ${name}: ${address} changed, the page's markers went ${before.length} → ${after.length}`,
          );
          continue;
        }
        before.forEach((marker, i) => {
          if (marker.address !== address) return;
          if (!after[i]!.text.toLowerCase().includes(words.toLowerCase())) {
            failures.push(
              `${id}, ${name}: ${address} changed to "${words}", but an element it marked shows "${after[i]!.text}" (${after[i]!.address})`,
            );
          }
        });
      }
    }
  }
  assert.deepEqual(failures, []);
});
