import { fieldMark, itemMark } from '@portfolio/kit';
import type { Link } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { heroOf, nestedCtasOf, present, squash } from './model';
import type { Marks } from './parts';

// Where the links Singular lists are written, for Studio's click to edit: the contact panel's and
// the colophon's links (contactLinksOf merges four lists, each address once), and the owner's
// labels a band's action or Contents shows.

/** A link contactLinksOf() may list, where it's written, and the item it is. */
interface LinkSource {
  readonly link: Link;
  readonly at: readonly AddressSegment[];
  readonly item: readonly AddressSegment[];
  /** The section a hero's call to action is in, whose item it needs outside the section's frame. */
  readonly section?: readonly AddressSegment[];
}

/** Every link contactLinksOf() reads, in its order: the portfolio's, the contact record's, the hero's and the nested calls to action's. */
function linkSources(input: VariantRenderInput): readonly LinkSource[] {
  const { portfolio } = input;
  const hero = heroOf(input);
  const own = (at: readonly AddressSegment[]) => ({ at, item: at });
  return [
    ...(portfolio.links ?? []).map((link, i) => ({ link, ...own(['links', i]) })),
    ...(portfolio.contact?.links ?? []).map((link, i) => ({
      link,
      ...own(['contact', 'links', i]),
    })),
    ...(hero?.ctas ?? []).map((link, i) => ({
      link,
      ...own(['sections', hero!.id, 'ctas', i]),
      section: ['sections', hero!.id],
    })),
    ...nestedCtasOf(input).flatMap((cta) =>
      (['primaryAction', 'secondaryAction'] as const).flatMap((key) =>
        cta[key]
          ? [{ link: cta[key]!, at: ['sections', cta.id, key], item: ['sections', cta.id] }]
          : [],
      ),
    ),
  ];
}

const urlKey = (url: string) => url.trim().toLowerCase().replace(/\/+$/, '');

/**
 * A listed link's marks: on the link, its item and its label's field where linkText() shows the
 * label; on the row around it, a hero call to action's section. A link listed under a later one's
 * label is marked where that label is written.
 */
export function contactLinkMarks(
  input: VariantRenderInput,
  link: Link,
): { readonly row: Marks; readonly link: Marks } {
  if (!input.marks) return { row: {}, link: {} };
  const sources = linkSources(input);
  const source =
    sources.find((each) => each.link === link) ??
    sources.find(
      (each) => urlKey(each.link.url) === urlKey(link.url) && each.link.label === link.label,
    );
  if (!source) return { row: {}, link: {} };
  return {
    row: source.section ? itemMark(input, ...source.section) : {},
    link: {
      ...(present(link.label) ? fieldMark(input, ...source.at, 'label') : {}),
      ...itemMark(input, ...source.item),
    },
  };
}

/** Where a text is written, and the item it belongs to. */
export interface Place {
  readonly at: readonly AddressSegment[];
  readonly item?: readonly AddressSegment[];
  /** The section it's in, whose item it needs outside that section's frame. */
  readonly section?: readonly AddressSegment[];
}

/**
 * Where an owner's label for a link is written: the link to `url` whose squashed label is `label`.
 * Two links may share their words (a "Website" in two lists, a hero's "Get in touch" beside a
 * call to action's), so the address picks the one (the Phase 3 review's C1).
 */
export function labelSource(
  input: VariantRenderInput,
  label: string,
  url: string,
): Place | undefined {
  const source = linkSources(input).find(
    (each) =>
      present(each.link.label) &&
      squash(each.link.label) === label &&
      urlKey(each.link.url) === urlKey(url),
  );
  return source
    ? {
        at: [...source.at, 'label'],
        item: source.item,
        ...(source.section ? { section: source.section } : {}),
      }
    : undefined;
}
