// The page a Studio preview frame shows (the Studio mockup's page switch),
// for both Studios: Demo Studio's frame loads it by path, Owner Studio's
// navigates to it over #7's channel. Plain data, so neither Studio imports
// the other's code.

/**
 * The page a preview frame shows (the Studio mockup's page switch): Home,
 * Home at its Work section, or a case study by its slug, keeping the
 * selection. Every composition renders all three, the Work section by the
 * fixed `work` id.
 */
export type FramePage =
  | { readonly kind: 'home' }
  | { readonly kind: 'work' }
  | { readonly kind: 'case'; readonly slug: string };

export const HOME_PAGE: FramePage = Object.freeze({ kind: 'home' });

/** The frame route a page is, as #7's navigate message and a frame's own route name it. */
export function pageRoute(page: FramePage): string {
  return page.kind === 'case' ? `/work/${encodeURIComponent(page.slug)}` : '/';
}

/**
 * What the owner's frame shows (Studio v1.1, §5.4.2): the page switch's page, and the frame's own
 * page when it went to one the switch doesn't name: a composition's path view (Chapters' chapter
 * pages and back matter) or another work's case study, which the frame keeps, across a reload,
 * until a page is picked. Demo's frame keeps to the switch's pages (FramePage).
 */
export interface PageState {
  readonly kind: FramePage['kind'];
  readonly path: string | null;
}

/** The route the switch's case study is, when the portfolio has one. */
const caseRoute = (caseSlug: string | null) =>
  caseSlug === null ? null : pageRoute({ kind: 'case', slug: caseSlug });

/** The route the owner's frame shows for `state`: its own page, else the switch's. */
export function frameRoute(state: PageState, caseSlug: string | null): string {
  if (state.path !== null) return state.path;
  return state.kind === 'case' ? (caseRoute(caseSlug) ?? '/') : '/';
}

/**
 * Where the owner's frame is once it went to `to` itself (a link the reader followed): Home, the
 * switch's Home or its Work section as it was (the case study's Home is Home); the switch's case
 * study; or any other route, the frame's own page.
 */
export function followRoute(now: PageState, to: string, caseSlug: string | null): PageState {
  if (to === '/') {
    return { kind: now.kind === 'work' && now.path === null ? 'work' : 'home', path: null };
  }
  if (to === caseRoute(caseSlug)) return { kind: 'case', path: null };
  return { kind: now.kind === 'case' ? 'home' : now.kind, path: to };
}

/** Which page a frame's route is: a case study under /work, else Home. */
export function pageOfRoute(route: string): FramePage['kind'] {
  return /^\/work\/[^/]+/.test(route) ? 'case' : 'home';
}

/**
 * The case study a page switch opens: the portfolio's signature work, else
 * its first work with a case study and a slug, or null when it has none.
 */
export function caseStudySlug(portfolio: unknown): string | null {
  const model = (portfolio ?? {}) as {
    readonly signature?: unknown;
    readonly works?: readonly {
      readonly id?: unknown;
      readonly slug?: unknown;
      readonly caseStudy?: unknown;
    }[];
  };
  const works = Array.isArray(model.works) ? model.works : [];
  const withCase = works.filter(
    (work) => typeof work.slug === 'string' && work.slug !== '' && work.caseStudy !== undefined,
  );
  const signature = withCase.find((work) => work.id === model.signature);
  const slug = (signature ?? withCase[0])?.slug;
  return typeof slug === 'string' ? slug : null;
}
