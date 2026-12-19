// Shell's quality unit (#11, Slice 1, item 4), from pnpm register-variant. As
// for the fallback composition: under read-only a site page takes the
// visitor's display mode from the preference cookie (#19, Slice 4), never
// from the query the high-contrast row sets, so the row can't take there, and
// fails closed as an ignored emulation. The display-mode cells publish
// high-contrast in the site document instead. Remove this once the row sets
// the cookie.
//
// Shell's own widget (variants-10 brief §5.6) is the palette: the status
// line's jump button opens a modal dialog with a combobox over the page's
// sections, works and links, and its count is a polite live region.
import type { Interaction, NotApplicable } from '../../tests/quality/lib/registration';

export const interactions: readonly Interaction[] = [
  { kind: 'dialog', name: 'jump', route: '/' },
  {
    kind: 'status',
    name: 'Jump to a section, work, or link',
    route: '/',
    announces: "How many entries match the query, such as '3 matches'",
  },
];

export const notApplicable: readonly NotApplicable[] = [
  {
    match: { row: 'high-contrast' },
    reason:
      "Under read-only a site page reads the visitor's display mode from the preference cookie, not the query the row sets; the display-mode cells publish high-contrast in the site document, and the primitives run in it through the tuples that publish it.",
  },
];

// The content sweep's rulings (apps/web/src/server/content-sweep.test.tsx):
// what Shell leaves out of what the owner wrote, on purpose, each for a design
// reason that names its concept item.
export const contentRuled = [
  {
    field: 'section(hero).greeting',
    reason:
      "whoami opens on the thesis as its first output line, the page's h1, with the owner's name its prefix (SH-M1, variants-10 brief N5), and Shell prints no greeting comment over it, so the hero's greeting has no line to print on.",
  },
];

// Coverage is whole since its phase 2: it renders every core kind itself and
// its own case-study page (routes.work: bespoke), the man page, so
// check:variants and the outline sweep fail it for any shared section, on
// home or a work's page.

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a value a command line,
// the prompt, a metric's key or the media repeat, unmarked, each on its page. Shell idiom: the
// commands are hidden from assistive technology, and each value is marked where its own line shows it.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const COMMANDS =
  "A command line's argument, the status line and the panes' paths print the section's path (its title as a slug, `~/about`, `papers.bib`) or an address (`mail you@host`), shell idiom the composition makes, which spells this value.";
const PROMPT =
  "The prompt's user@host, made from a link's handle and the owner's location, spells this value.";
const KEYS = "A figure's key, the figures' own label (`years engineering`), spells this value.";
const BIBURL = "A BibTeX entry's url field prints the paper's address, which holds its DOI.";
const CREDIT =
  "A photograph's credit, the media's own, names the owner, shown and marked in the heading.";
const SLUG =
  "A work's address shown as its slug (`postmortem-template-kit`), the composition's path, repeats words of this value.";
export const marksRuled = [
  repeats('academic /', 'evidence(publication).doi', BIBURL),
  repeats('consulting /work/lumen-health-migration', 'evidence(client).title', COMMANDS),
  ...repeatsOn(
    ['photography /', 'sample /', 'sample /work/postmortem-template-kit'],
    'evidence(external-work).categories',
    COMMANDS,
  ),
  repeats('sample /', 'evidence(external-work).title', COMMANDS),
  repeats('academic /', 'evidence(publication).authors', COMMANDS),
  repeats(
    'consulting /work/lumen-health-migration',
    'evidence(testimonial).source.organization',
    COMMANDS,
  ),
  ...repeatsOn(
    [
      'academic /',
      'complete /',
      'consulting /',
      'design /',
      'engineering /',
      'mixed /',
      'photography /',
      'sample /',
    ],
    'identity.email',
    COMMANDS,
  ),
  ...repeatsOn(
    ['consulting /', 'design /', 'engineering /', 'hidden-canary /'],
    'identity.name',
    COMMANDS,
  ),
  ...repeatsOn(['design /', 'engineering /', 'mixed /', 'sample /'], 'links.label', COMMANDS),
  repeats('engineering /', 'meta.title', COMMANDS),
  ...repeatsOn(
    ['long-text /', 'sample /work/postmortem-template-kit'],
    'practice.skills.items',
    COMMANDS,
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'practice.skills.name',
    COMMANDS,
  ),
  repeats('sample /work/postmortem-template-kit', 'practice.tools.items.name', COMMANDS),
  ...repeatsOn(
    [
      'academic /',
      'consulting /',
      'design /',
      'engineering /',
      'hidden-canary /',
      'music /',
      'photography /',
      'sample /',
      'sparse /',
    ],
    'section(chronology).title',
    COMMANDS,
  ),
  ...repeatsOn(
    [
      'consulting /',
      'consulting /work/lumen-health-migration',
      'design /',
      'design /work/the-water-beneath-the-dashboard',
      'engineering /',
      'engineering /work/shipyard',
      'long-text /',
      'sparse /',
      'writing /',
      'writing /work/the-lending-library',
    ],
    'section(contact).title',
    COMMANDS,
  ),
  ...repeatsOn(['consulting /', 'sample /'], 'section(cta).title', COMMANDS),
  repeats('hidden-canary /', 'section(custom).title', COMMANDS),
  ...repeatsOn(
    [
      'academic /',
      'consulting /',
      'engineering /',
      'hidden-canary /',
      'photography /',
      'sample /',
      'writing /',
    ],
    'section(evidence).title',
    COMMANDS,
  ),
  repeats('sample /', 'section(fun-facts).title', COMMANDS),
  ...repeatsOn(
    [
      'engineering /',
      'engineering /work/shipyard',
      'long-text /',
      'sample /',
      'sample /work/postmortem-template-kit',
      'sparse /',
      'writing /',
      'writing /work/the-lending-library',
    ],
    'section(lede).title',
    COMMANDS,
  ),
  ...repeatsOn(
    [
      'academic /work/canopy-drought-memory',
      'consulting /',
      'design /',
      'engineering /',
      'large /',
      'long-text /',
      'photography /',
      'sample /',
      'sparse /',
    ],
    'section(practice).title',
    COMMANDS,
  ),
  ...repeatsOn(
    [
      'academic /',
      'consulting /',
      'design /',
      'engineering /',
      'engineering /work/shipyard',
      'hidden-canary /',
      'large /',
      'long-text /',
      'missing-media /',
      'photography /',
      'photography /work/harbors',
      'sample /',
      'sparse /',
      'writing /',
    ],
    'section(works).title',
    COMMANDS,
  ),
  repeats('sample /', 'work(audio-video).series', COMMANDS),
  ...repeatsOn(
    ['large /', 'missing-media /', 'photography /', 'photography /work/harbors', 'sample /'],
    'work(image-series).title',
    COMMANDS,
  ),
  repeats('academic /work/canopy-drought-memory', 'work(research).title', COMMANDS),
  repeats('sample /', 'work(software).links.label', COMMANDS),
  repeats('sample /', 'work(software).role', COMMANDS),
  ...repeatsOn(
    [
      'complete /work/project-name',
      'engineering /work/shipyard',
      'sample /work/postmortem-template-kit',
    ],
    'work(software).title',
    COMMANDS,
  ),
  repeats('sample /work/postmortem-template-kit', 'work(software).tools', COMMANDS),
  repeats('consulting /work/lumen-health-migration', 'work(system).organization', COMMANDS),
  repeats('design /work/the-water-beneath-the-dashboard', 'work(system).title', COMMANDS),
  repeats('sample /', 'work(writing).publication', COMMANDS),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'work(writing).tags',
    COMMANDS,
  ),
  ...repeatsOn(
    ['sample /work/postmortem-template-kit', 'writing /work/the-lending-library'],
    'work(writing).title',
    COMMANDS,
  ),
  repeats('sample /work/postmortem-template-kit', 'work(writing).tools', COMMANDS),
  ...repeatsOn(['photography /', 'photography /work/harbors'], 'identity.name', CREDIT),
  ...repeatsOn(
    [
      'complete /',
      'consulting /',
      'design /',
      'design /work/the-water-beneath-the-dashboard',
      'engineering /',
      'sample /',
    ],
    'evidence(metric).statement',
    KEYS,
  ),
  repeats('music /', 'chronology(event).location', PROMPT),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'evidence(exhibition).location',
    PROMPT,
  ),
  ...repeatsOn(['complete /', 'complete /work/project-name'], 'identity.location', PROMPT),
  ...repeatsOn(['complete /', 'complete /work/project-name'], 'identity.name', PROMPT),
  repeats('sample /work/postmortem-template-kit', 'evidence(award).description', SLUG),
  repeats('sample /work/postmortem-template-kit', 'chronology(role).highlights', SLUG),
];
