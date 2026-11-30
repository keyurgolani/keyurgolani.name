// Horizontal Cinema's quality unit (#11, Slice 1, item 4; #17; redesign).
// Its one status change is the scene controller's live region, which says
// the scene a step lands on once the move settles. As for the fallback composition: under
// read-only a site page takes the visitor's display mode from the
// preference cookie (#19, Slice 4), never from the query the high-contrast
// row sets, so the row can't take there, and fails closed as an ignored
// emulation. The display-mode cells publish high-contrast in the site
// document instead. Remove this once the row sets the cookie.
import type { Interaction, NotApplicable } from '../../tests/quality/lib/registration';

export const interactions: readonly Interaction[] = [
  {
    kind: 'status',
    name: 'Next scene',
    route: '/',
    announces:
      "The scene a step lands on and its place in the strip, such as 'Postmortem Template Kit, 2 of 26'",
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
// what this composition leaves out of what the owner wrote, on purpose.
export const contentRuled = [
  {
    field: 'section(hero).greeting',
    reason:
      "The opening leads with the thesis (F5), and the craft dossier's template smell 4, the small-name hero that opens on a greeting, rules the greeting out of it.",
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value the
// composition's own words, a platform's name, an address or the media repeat, unmarked, each on
// its page. Every page of the strip is ruled on its List view too, which sets the same scenes.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
/** A pair's home and its List view. */
const strip = (pair: string) => [`${pair} /`, `${pair} /list`];
const PLATFORMS =
  "The end credits and the Get in touch scene name a link by its platform (GitHub, LinkedIn, Orcid, Website), the composition's own words, which this label repeats.";
const CREDIT_WORDS =
  "The end credits' Contact, the top line's and the chapter sheet's Get in touch, the scene list's Timeline, and The signature work in a bar are the composition's own words, which this value repeats.";
const COUNTS =
  'A scene\'s credit counts what it holds by its noun ("2 papers", "3 essays"), the composition\'s own words, which this title repeats.';
const CUT_FIGURE =
  "A figure's label, cut from the sentence that states it (a highlight's or the outcomes' first words, \"Mean time to detect\"), is a small cut, the field's fallback: a click opens its record, where the field is whole (§5.4.2's cut-value policy).";
export const marksRuled = [
  ...['academic', 'consulting', 'hidden-canary', 'music', 'photography', 'sample'].flatMap((pair) =>
    repeatsOn(strip(pair), 'links.label', PLATFORMS),
  ),
  ...repeatsOn(
    [
      'academic /work/canopy-drought-memory',
      'consulting /work/lumen-health-migration',
      'photography /work/harbors',
      'sample /work/postmortem-template-kit',
    ],
    'links.label',
    PLATFORMS,
  ),
  ...repeatsOn(
    [...strip('sample'), 'sample /work/postmortem-template-kit'],
    'work(software).links.label',
    PLATFORMS,
  ),
  ...repeatsOn(
    strip('mixed'),
    'links.label',
    "The signature work's own address reads as its host, which spells a link's label of the owner's.",
  ),
  ...['consulting', 'design', 'engineering', 'writing'].flatMap((pair) =>
    repeatsOn(strip(pair), 'section(contact).title', CREDIT_WORDS),
  ),
  ...repeatsOn(
    [
      ...strip('long-text'),
      ...strip('sample'),
      'consulting /work/lumen-health-migration',
      'design /work/the-water-beneath-the-dashboard',
      'engineering /work/shipyard',
      'writing /work/the-lending-library',
      'sample /work/postmortem-template-kit',
    ],
    'section(contact).title',
    CREDIT_WORDS,
  ),
  ...repeatsOn(
    [
      ...strip('engineering'),
      'engineering /work/shipyard',
      ...strip('sample'),
      'sample /work/postmortem-template-kit',
    ],
    'section(hero).ctas.label',
    CREDIT_WORDS,
  ),
  ...repeatsOn(strip('photography'), 'section(chronology).title', CREDIT_WORDS),
  ...repeatsOn(strip('engineering'), 'section(works).title', CREDIT_WORDS),
  ...['academic', 'photography', 'sample', 'writing'].flatMap((pair) =>
    repeatsOn(strip(pair), 'section(evidence).title', COUNTS),
  ),
  ...['long-text', 'missing-media'].flatMap((pair) =>
    repeatsOn(strip(pair), 'section(works).title', COUNTS),
  ),
  ...repeatsOn(
    [...strip('academic'), 'academic /work/canopy-drought-memory'],
    'section(practice).title',
    "A work's medium, Research, the composition's own word in its facts and its case's slate, repeats this title.",
  ),
  ...repeatsOn(
    strip('sample'),
    'evidence(external-work).buttonText',
    "A work's Listen, the composition's own word for its audio, repeats this button's text.",
  ),
  ...repeatsOn(
    strip('sample'),
    'evidence(external-work).highlights.label',
    "A scene's number in a chapter's contents, 8, repeats a figure of a record's.",
  ),
  ...repeatsOn(
    strip('academic'),
    'evidence(publication).authors',
    "The Get in touch scene prints a link's address, which spells an author's name.",
  ),
  ...['complete', 'hidden-canary'].flatMap((pair) =>
    repeatsOn(
      strip(pair),
      'identity.name',
      "The GitHub scene prints the account's handle, which spells the owner's name, shown and marked on the title card.",
    ),
  ),
  ...repeatsOn(
    [...strip('photography'), 'photography /work/harbors'],
    'identity.name',
    "A photograph's credit, the media's own, names the owner, shown and marked on the title card.",
  ),
  repeats(
    'photography /work/harbors',
    'evidence(exhibition).location',
    "A photograph's caption line, the media's own, names where it was taken, which this value repeats.",
  ),
  ...repeatsOn(
    ['engineering /work/shipyard', 'sample /work/postmortem-template-kit'],
    'work(software).caseStudy.outcomes',
    CUT_FIGURE,
  ),
  ...repeatsOn(
    ['engineering /work/shipyard', 'sample /work/postmortem-template-kit'],
    'chronology(role).highlights',
    CUT_FIGURE,
  ),
];
