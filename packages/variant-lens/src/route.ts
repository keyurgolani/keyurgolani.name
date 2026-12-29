import type { Link, Section } from '@portfolio/schema';
import { isRoutedWork } from '@portfolio/kit/sections';
import { routeHref, type VariantRenderInput } from '@portfolio/variant-contract';

/**
 * What a page is given, with the owner's links that name a place on the site
 * going there from this page: an action written as a case study's path
 * (`/work/<slug>`) takes the address the host gives that page, and off home,
 * where the closing block shows them too, a link to a section (`#<id>`) goes
 * to home's.
 */
export function routed(input: VariantRenderInput): VariantRenderInput {
  const { portfolio, route } = input;
  const toHome = <L extends Link>(link: L): L =>
    route.route !== 'home' && /^#./.test(link.url) ? { ...link, url: `/${link.url}` } : link;
  const toPlace = <L extends Link>(link: L): L => {
    const slug = portfolio.works.find(
      (work) => isRoutedWork(work) && link.url === `/work/${work.slug}`,
    )?.slug;
    return slug === undefined
      ? toHome(link)
      : { ...link, url: routeHref(input, { route: 'work', slug }) };
  };
  const sections = portfolio.sections.map((section): Section => {
    if (section.kind === 'hero' && section.ctas)
      return { ...section, ctas: section.ctas.map(toPlace) };
    if (section.kind !== 'cta') return section;
    const { primaryAction, secondaryAction } = section;
    return {
      ...section,
      ...(primaryAction ? { primaryAction: toPlace(primaryAction) } : {}),
      ...(secondaryAction ? { secondaryAction: toPlace(secondaryAction) } : {}),
    };
  });
  const { contact } = portfolio;
  return {
    ...input,
    portfolio: {
      ...portfolio,
      links: portfolio.links.map(toHome),
      ...(contact?.links ? { contact: { ...contact, links: contact.links.map(toHome) } } : {}),
      sections,
    },
  };
}
