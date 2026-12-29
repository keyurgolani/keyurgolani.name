import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolvePortfolioView, type ParsedPair, type Portfolio } from '@portfolio/schema';
import { readPair } from '@portfolio/schema/node';
import {
  buildRenderInput,
  validateManifest,
  type RouteTarget,
  type VariantManifest,
  type VariantRenderInput,
} from '@portfolio/variant-contract';
import { CONTRACT_FIXTURES, contractFixture } from '@portfolio/variant-contract/node';
import Lens from '..';

// What the package's tests share: its manifest, the bundled sample and the
// contract fixtures, a change to one of them, and a page as the server sends
// it to a browser with no script.

// tsx compiles JSX to React.createElement calls, so the tests supply React.
Object.assign(globalThis, { React });

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const PACKAGE = JSON.parse(readFileSync(file('../../package.json'), 'utf8'));

export const STYLES = readFileSync(file('../styles.css'), 'utf8');

/** The text of every module that writes markup. */
export const SOURCES = ['..', '../renderers'].flatMap((dir) =>
  readdirSync(file(dir))
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => readFileSync(file(`${dir}/${name}`), 'utf8')),
);

export const MANIFEST = (() => {
  const result = validateManifest(JSON.parse(readFileSync(file('../../manifest.json'), 'utf8')), {
    packageName: PACKAGE.name,
    exports: PACKAGE.exports,
  });
  assert.ok(result.ok, JSON.stringify(result.ok ? [] : result.diagnostics));
  return result.manifest as VariantManifest;
})();

/** The sample and every contract fixture, by name. */
export const PAIRS = ['sample', ...CONTRACT_FIXTURES.map(({ name }) => name)];

/** A pair by its name, with a change made to its portfolio. */
export function pairOf(name: string, change?: (portfolio: Portfolio) => void): ParsedPair {
  const read = readPair(
    name === 'sample'
      ? {
          portfolio: file('../../../../portfolio.example.yml'),
          site: file('../../../../site.example.yml'),
        }
      : contractFixture(name).files,
  );
  assert.ok(read.ok, `${name}: ${JSON.stringify(read)}`);
  const pair = structuredClone(read.pair);
  change?.(pair.portfolio);
  return pair;
}

export interface PageOptions {
  readonly route?: RouteTarget;
  readonly idPrefix?: string;
}

export const inputOf = (
  pair: ParsedPair,
  { route = { route: 'home' }, idPrefix = '' }: PageOptions = {},
): VariantRenderInput =>
  buildRenderInput({
    view: resolvePortfolioView(pair, {}, { mediaBase: '/media' }),
    manifest: MANIFEST,
    route,
    basePath: '',
    origin: 'https://rowan.test',
    requestTime: '2026-01-01T00:00:00Z',
    idPrefix,
  });

export const render = (input: VariantRenderInput) => renderToStaticMarkup(<Lens input={input} />);

/** The page of the first work that has one. */
export function studyOf(pair: ParsedPair): VariantRenderInput {
  const work = inputOf(pair).portfolio.works.find(({ slug, caseStudy }) => slug && caseStudy);
  assert.ok(work?.slug, 'a work with its own page');
  return inputOf(pair, { route: { route: 'work', slug: work.slug } });
}

export const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

/** The first element `open` opens, whole. */
export function element(html: string, open: RegExp): string {
  const match = open.exec(html);
  assert.ok(match, `the page holds ${open}`);
  const name = /^<([a-z0-9]+)/.exec(match[0])![1]!;
  const tags = new RegExp(`<(/?)${name}(?=[\\s>])[^>]*>`, 'g');
  tags.lastIndex = match.index;
  let depth = 0;
  for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) return html.slice(match.index, tags.lastIndex);
  }
  assert.fail(`${open} never closes`);
}

/** Markup as its words. */
export const wordsOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
