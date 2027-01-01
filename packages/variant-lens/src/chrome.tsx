import { fieldMark } from '@portfolio/kit';
import {
  NavigationMenuSlot,
  VisitorControlSlot,
  type Destination,
  type NavigationModel,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { menuGroups, type IndexGroup } from './index-groups';
import { Directed, dirOf, uiDirOf } from './parts';
import { wholeWords } from './whole';

// The chrome every page has: the name, the destinations and, on a narrow
// screen, a Menu; and the index at the page's end.

/** Below this, the Menu stands in for the destinations, and the visitor's control moves into it. */
const NARROW = '(width < 48rem)';

/** Every id the owner's content holds, anywhere in it: any of them can be an element's id on the page. */
function contentIds(value: unknown, found: Set<string>): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) contentIds(item, found);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'id' && typeof item === 'string') found.add(item);
      else contentIds(item, found);
    }
  }
  return found;
}

/**
 * The Menu's local id. It has the form an owner's ids have, single hyphens
 * only, so it's `lens-menu` unless the content already holds that id, and
 * otherwise the first of `lens-menu-2`, `lens-menu-3`, and on, that it
 * doesn't.
 */
function menuId(portfolio: VariantRenderInput['portfolio']): string {
  const taken = contentIds(portfolio, new Set());
  let id = 'lens-menu';
  for (let n = 2; taken.has(id); n += 1) id = `lens-menu-${n}`;
  return id;
}

/** The ids the chrome and the index take. Two hyphens: no content id has them, so none can take these. */
const chromeIds = (prefix: string) => ({
  site: `${prefix}lens--site`,
  index: `${prefix}lens--index`,
  indexTitle: `${prefix}lens--index-title`,
});

/**
 * The grouped index: each head a link, its entries a quieter list under it.
 * Heads with no entries at all, as on a case study with no other works, are
 * a run of plain links at the body's size instead of labels over nothing.
 */
function IndexList({
  groups,
  short = false,
}: {
  readonly groups: readonly IndexGroup[];
  /** A case study's: the destinations on one line, over the other works. */
  readonly short?: boolean;
}) {
  const flat = groups.every(({ entries }) => entries.length === 0);
  const form = flat ? 'flat' : short ? 'short' : undefined;
  return (
    <ul className={form ? `lens-index__groups lens-index__groups--${form}` : 'lens-index__groups'}>
      {groups.map(({ head, entries }) => (
        // A flat run's items are links in a row, not groups spaced down a column.
        <li key={head.key} className={flat ? undefined : 'lens-index__group'}>
          <a
            className="lens-index__head"
            href={head.href}
            lang={head.lang}
            data-type-role={flat ? undefined : 'label'}
            {...head.marks}
          >
            {/* An inner run, so the head keeps the index's alignment. */}
            <Directed dir={head.dir}>{head.text}</Directed>
          </a>
          {entries.length > 0 ? (
            <ul className="lens-index__links">
              {entries.map((entry) => (
                <li key={entry.key}>
                  <a href={entry.href} lang={entry.lang} dir={entry.dir} {...entry.marks}>
                    <span>{wholeWords(entry.text)}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** The Menu's content: the destinations as large links, then every section behind one disclosure. */
function MenuContent({
  model,
  groups,
  current,
  uiLang,
}: {
  readonly model: NavigationModel;
  readonly groups: readonly IndexGroup[];
  readonly current: Destination['id'] | undefined;
  readonly uiLang: 'en' | undefined;
}) {
  const sections = menuGroups(model, groups);
  return (
    <>
      <ul className="lens-menu__destinations">
        {model.primary.map((destination) => (
          <li key={destination.id}>
            <a
              href={destination.href}
              lang={destination.lang}
              data-type-role="title"
              aria-current={destination.id === current ? 'page' : undefined}
            >
              <Directed dir={dirOf(destination.lang)}>{destination.label}</Directed>
            </a>
          </li>
        ))}
      </ul>
      {sections.length > 0 ? (
        // The platform's disclosure slots, written out: a native details element, open
        // with no script, with the primitive's chevron saying whether it's open.
        <details className="lens-menu__all" data-ui-slot="disclosure" data-marker="chevron">
          <summary data-ui-slot="disclosure.summary" lang={uiLang}>
            <Directed dir={uiDirOf(uiLang)}>All sections</Directed>
          </summary>
          <div data-ui-slot="disclosure.content">
            <IndexList groups={sections} />
          </div>
        </details>
      ) : null}
    </>
  );
}

/** The persistent chrome: the name, the destinations, and on a narrow screen a Menu. */
export function Header({
  input,
  model,
  groups,
  current,
  uiLang,
}: {
  readonly input: VariantRenderInput;
  readonly model: NavigationModel;
  readonly groups: readonly IndexGroup[];
  readonly current?: Destination['id'];
  readonly uiLang: 'en' | undefined;
}) {
  const ids = chromeIds(input.ids.prefix);
  return (
    <header className="lens-header">
      {/*
       * The platform's navigation primitive, its slots written out, since
       * <Navigation> is a client component: the platform's stylesheet sizes
       * each link's target.
       */}
      <nav
        className="lens-nav"
        data-ui-slot="navigation"
        data-orientation="horizontal"
        aria-labelledby={ids.site}
      >
        <span id={ids.site} lang={uiLang} hidden>
          Site
        </span>
        <a className="lens-home" href={model.name.href} {...fieldMark(input, 'identity', 'name')}>
          {model.name.label}
        </a>
        {model.primary.length > 0 ? (
          <ul className="lens-destinations" data-ui-slot="navigation.list">
            {model.primary.map((destination) => (
              <li key={destination.id} data-ui-slot="navigation.item">
                <a
                  data-ui-slot="navigation.link"
                  href={destination.href}
                  lang={destination.lang}
                  aria-current={destination.id === current ? 'page' : undefined}
                >
                  <Directed dir={dirOf(destination.lang)}>{destination.label}</Directed>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {model.primary.length > 0 || groups.length > 0 ? (
          <div className="lens-menu">
            <NavigationMenuSlot
              id={menuId(input.portfolio)}
              label="Menu"
              {...(uiLang ? { lang: uiLang } : {})}
              // The index when there is one, else the first destination: a place that's on the page.
              href={groups.length > 0 ? `#${ids.index}` : model.primary[0]!.href}
              visitorControl={{ media: NARROW }}
            >
              <MenuContent model={model} groups={groups} current={current} uiLang={uiLang} />
            </NavigationMenuSlot>
          </div>
        ) : null}
      </nav>
      <VisitorControlSlot />
    </header>
  );
}

/** The index, as navigation: the page's back matter, before the closing block. */
export function Index({
  input,
  groups,
  short,
  uiLang,
}: {
  readonly input: VariantRenderInput;
  readonly groups: readonly IndexGroup[];
  readonly short?: boolean;
  readonly uiLang: 'en' | undefined;
}) {
  if (groups.length === 0) return null;
  const ids = chromeIds(input.ids.prefix);
  return (
    <nav id={ids.index} className="lens-index" aria-labelledby={ids.indexTitle}>
      <h2 id={ids.indexTitle} className="lens-index__title" lang={uiLang}>
        <Directed dir={uiDirOf(uiLang)}>Index</Directed>
      </h2>
      <IndexList groups={groups} short={short} />
    </nav>
  );
}
