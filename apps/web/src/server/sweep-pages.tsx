import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { resolvePortfolioView, routedWorks, type PublicView } from '@portfolio/schema';
import { readPair, readUnitFiles } from '@portfolio/schema/node';
import {
  buildRenderInput,
  href,
  type RouteTarget,
  type VariantManifest,
} from '@portfolio/variant-contract';
import { CONTRACT_FIXTURES } from '@portfolio/variant-contract/node';
// The registry loads the variant packages, which need React's client build, so a test that
// reads pages runs without the react-server condition (a .test.tsx file).
import { variantLoader } from '~/lib/variant-loaders';
import { REGISTRY } from '~/lib/variants';
import { resolveVisitorPath } from '~/lib/visitor-routes';

// The pages the sweeps read (moved from the content sweep, content-sweep.test.tsx): every pair a
// published page renders, and every page a visitor reaches on one with a composition selected,
// rendered statically as the server sends it, public or, for the mark sweep, as a preview
// renders it (`marks`, Studio v1.1, §5.4.2), or as the server streams it (`stream`, with the
// comments between adjacent text nodes) for scripts/public-bytes.ts. Tests and that script alone
// import it.

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

/** One pair a published page renders: a contract fixture, or the bundled sample. */
export interface SweepPair {
  readonly name: string;
  readonly files: { readonly portfolio: string; readonly site: string };
  readonly dir: string | null;
}

/** One page a visitor reaches: its path, its markup as the server sends it, and the work it's under. */
export interface SweepPage {
  readonly route: string;
  readonly html: string;
  /** The work whose own page this is, or a view under it; null elsewhere. */
  readonly workId: string | null;
  /** The composition the host renders it in: the selected one, or another, such as the fallback. */
  readonly composition: string;
}

/** Every pair a published page renders here: the contract fixtures, and the bundled sample. */
export const PAIRS: readonly SweepPair[] = [
  ...CONTRACT_FIXTURES.map((fixture) => ({
    name: fixture.name,
    files: fixture.files,
    dir: fixture.files.portfolio.replace(/\/portfolio\.yml$/, ''),
  })),
  {
    name: 'sample',
    files: { portfolio: `${REPO}portfolio.example.yml`, site: `${REPO}site.example.yml` },
    dir: null,
  },
];

/**
 * Every visitor route `view` has for a composition: home, each work's case
 * study, and each of the manifest's path views without a parameter, under
 * home and under each case study. A path view under home that takes a
 * parameter, such as Chapters' chapters/{chapter}, is read from home's own
 * links (homeViews), as network-off.test.tsx reads it; one under a work has
 * none to read, so it asks for its values.
 */
export function visitorRoutes(view: PublicView, manifest: VariantManifest): RouteTarget[] {
  const slugs = [...routedWorks(view).values()].map((path) => path.slice('/work/'.length));
  const targets: RouteTarget[] = [
    { route: 'home' },
    ...slugs.map((slug) => ({ route: 'work' as const, slug })),
  ];
  for (const declared of manifest.routes.views) {
    if (declared.type !== 'path') continue;
    if (declared.segment.includes('{')) {
      assert.ok(
        declared.under === 'home',
        `${manifest.id}'s ${declared.id} takes a parameter: give this sweep its values`,
      );
      continue;
    }
    // A view without a parameter is read once the page above it links it (linkedViews).
  }
  return targets;
}

/**
 * The path views without a parameter that a page links to: from home, those under home;
 * from a work's own page, those under that work. A view no page links adds nothing to the
 * reading, so what only it prints counts as dropped (the lead's ruling on 064edf083).
 */
export function linkedViews(
  manifest: VariantManifest,
  from: RouteTarget,
  html: string,
): RouteTarget[] {
  const links = rootLinks(html);
  return manifest.routes.views.flatMap((declared): RouteTarget[] => {
    if (declared.type !== 'path' || declared.segment.includes('{')) return [];
    const target: RouteTarget | undefined =
      from.route === 'home' && declared.under === 'home'
        ? { route: 'view', view: declared, params: {} }
        : from.route === 'work' && declared.under === 'work'
          ? { route: 'view', view: declared, params: {}, slug: from.slug }
          : undefined;
    return target && links.has(href(target).replace(/\/$/, '') || '/') ? [target] : [];
  });
}

/** A page's root-relative link paths, without query, fragment, or trailing slash. */
function rootLinks(html: string): Set<string> {
  return new Set(
    [...html.matchAll(/\shref="(\/[^"?#]*)/g)].map(([, path]) => path!.replace(/\/$/, '') || '/'),
  );
}

/**
 * The parameterized path views under home that home's markup links to, with the values its
 * links give, as a visitor reaches them (the same reading as network-off.test.tsx's).
 * It reads root-relative links (`href="/…"`) only: a relative one is missed, and its page's
 * strings count as dropped, so it fails closed.
 */
export function homeViews(manifest: VariantManifest, homeHtml: string): RouteTarget[] {
  const paths = rootLinks(homeHtml);
  const targets: RouteTarget[] = [];
  for (const declared of manifest.routes.views) {
    if (declared.type !== 'path' || declared.under !== 'home' || !declared.segment.includes('{'))
      continue;
    const names: string[] = [];
    const pattern = declared.segment
      .split('/')
      .map((piece) => {
        const param = /^\{([a-z][a-zA-Z0-9]*)\}$/.exec(piece);
        if (!param) return piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        names.push(param[1]!);
        return '([a-z0-9]+(?:-[a-z0-9]+)*)';
      })
      .join('/');
    const exact = new RegExp(`^/${pattern}$`);
    for (const path of paths) {
      const match = exact.exec(path);
      if (!match) continue;
      const params = Object.fromEntries(names.map((name, i) => [name, match[i + 1]!]));
      targets.push({ route: 'view', view: declared, params });
    }
  }
  return targets;
}

const views = new Map<string, PublicView>();

/** The pair's public view, read once. */
export function viewOf(pair: SweepPair): PublicView {
  const known = views.get(pair.name);
  if (known) return known;
  const read = readPair(pair.files);
  assert.ok(read.ok, pair.name);
  const unit = pair.dir ? readUnitFiles(pair.dir) : { snapshots: {} };
  const view = resolvePortfolioView(
    read.pair,
    {
      snapshots: unit.snapshots,
      ...('media' in unit && unit.media ? { media: unit.media } : {}),
    },
    { mediaBase: '/media' },
  );
  views.set(pair.name, view);
  return view;
}

// A page the host renders in the same composition at the same path is the same page.
const rendered = new Map<string, string>();

/**
 * Every page a visitor reaches on `pair` with `id` selected, as the server sends it: home,
 * each work's own page, each path view the page above it links, and each parameterized one
 * under home that home links, each in the composition the host renders it in (the same
 * reading as network-off.test.tsx's). With `marks`, they're the preview's renders; with
 * `stream`, renderToString's, as the server streams them, else static markup.
 */
export async function pagesOf(
  id: string,
  pair: SweepPair,
  options: { readonly marks: boolean; readonly stream?: boolean },
): Promise<readonly SweepPage[]> {
  const view = viewOf(pair);
  const entry = REGISTRY.find(({ manifest }) => manifest.id === id);
  assert.ok(entry, `${id} is registered`);
  const selected = entry.manifest;
  const works = new Map(
    [...routedWorks(view)].map(([work, path]) => [path.slice('/work/'.length), work]),
  );
  const pages: SweepPage[] = [];
  const targets = visitorRoutes(view, selected);
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i]!;
    const segments = href(target).split('/').filter(Boolean).map(decodeURIComponent);
    const resolved = await resolveVisitorPath(
      { segments, basePath: '', selected: selected.id },
      async () => view,
    );
    assert.equal(resolved.kind, 'render', `${pair.name} ${selected.id} ${JSON.stringify(target)}`);
    if (resolved.kind !== 'render') continue;
    const { manifest } = resolved.composition.rendered;
    const route = href(resolved.target);
    const key = `${pair.name} ${options.marks ? 'marked' : 'public'}${options.stream ? ' streamed' : ''} ${manifest.id} ${route}`;
    let html = rendered.get(key);
    if (html === undefined) {
      const Variant = (await variantLoader(manifest.id)()).default;
      const input = buildRenderInput({
        view,
        manifest,
        route: resolved.target,
        basePath: '',
        origin: 'https://rowan.test',
        requestTime: '2026-01-01T00:00:00Z',
        ...(options.marks ? { marks: true } : {}),
      });
      html = (options.stream ? renderToString : renderToStaticMarkup)(<Variant input={input} />);
      rendered.set(key, html);
    }
    // Home's links give its parameterized views their values (its chapters, for
    // Chapters), and home's and a work page's links name the other views to read.
    if (manifest.id === selected.id && resolved.target.route !== 'view') {
      if (resolved.target.route === 'home') targets.push(...homeViews(manifest, html));
      targets.push(...linkedViews(manifest, resolved.target, html));
    }
    const slug = 'slug' in resolved.target ? resolved.target.slug : undefined;
    pages.push({
      route,
      html,
      workId: (slug && works.get(slug)) ?? null,
      composition: manifest.id,
    });
  }
  return pages;
}
