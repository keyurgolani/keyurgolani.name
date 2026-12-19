// Aurora Glass's quality unit (#11, Slice 1, item 4). As for the fallback
// composition: under read-only a site page takes the visitor's display mode
// from the preference cookie (#19, Slice 4), never from the query the
// high-contrast row sets, so the row can't take there, and fails closed as
// an ignored emulation. The display-mode cells publish high-contrast in the
// site document instead. Remove this once the row sets the cookie.
//
// No interaction is registered: a registered dialog has to show under one
// name on every cell of its route, and the capsule's Index button reads
// "Menu" on a phone, while Pause the sky shows only where the sky moves.
// The tester checks both from the template's "None registered" item.
// Aurora's own checks (brief §5.2, step 11) run where a unit can't export
// them: Pause stops both loops, the drift stops once the opening scrolls
// away, and no text sits on the sky, in tests/e2e/aurora-glass.spec.ts; every
// word off the chrome on a solid backing, in both modes, in
// tests/e2e/aurora-glass-backing.spec.ts (row 63); the glass ruling, the blur count and the loops' gates in
// packages/variant-aurora-glass/src/__tests__/composition.test.tsx.
import type { NotApplicable } from '../../tests/quality/lib/registration';

export const notApplicable: readonly NotApplicable[] = [
  {
    match: { row: 'high-contrast' },
    reason:
      "Under read-only a site page reads the visitor's display mode from the preference cookie, not the query the row sets; the display-mode cells publish high-contrast in the site document, and the primitives run in it through the tuples that publish it.",
  },
];

// Its home slice is its own (variants-10 brief §5.2, P1), so the distinct
// design guards hold it to every other composition: no `distinct` line.

// Its case-study page is its own since P2 (routes.work: bespoke), so no
// `coverage` line: check:variants and the outline sweep hold it to every kind.

// What Aurora leaves out on purpose (the content sweep's flip rule): each a
// field the fallback shows, and why this composition's design omits it.
export const contentRuled = [
  {
    field: 'practice.thesis',
    reason:
      "The thesis is split at its first sentence: the display line inside the h1, and the rest as the opening's standfirst.",
  },
  {
    field: 'evidence(publication).citation',
    reason:
      "A publication's row shows the title, venue, authors and date its formatted citation is made of.",
  },
  {
    field: 'work(writing).excerpt',
    reason:
      "Only the lead essay's excerpt is set as the band's pull quote; the other essays show their summaries.",
  },
  {
    field: 'work(writing).tags',
    reason: 'Aurora files no work under tags: its bands and folds are the grouping.',
  },
  {
    field: 'work(image-series).media.tags',
    reason:
      "Aurora files no photograph under tags: the Looking stage shows each one's caption and place.",
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value the
// composition's own words, a handle or a link's address repeat, unmarked, each on its page.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const BANDS =
  "The capsule's, the bands' and the Index's destination words (Work, Writing, Record, About) are the composition's own words, which this value repeats.";
const COUNTS =
  "A fold's count ('3 talks', '2 publications', '3 episodes') is the composition's own words, which this value repeats.";
const GITHUB =
  "A GitHub section with no snapshot links 'On GitHub as' and the username, the composition's words over a handle, which this value repeats.";
const OWN_WORDS =
  "The composition's own words (the signature sheet's kicker, an episode's Listen link, the case's part heads and its fact sheet's medium word), which this value repeats.";
const FORK =
  'The composition\'s own words for a fork ("Grew out of" its parent) repeat this description\'s first words.';
export const marksRuled = [
  ...repeatsOn(
    [
      'engineering /',
      'engineering /work/shipyard',
      'sparse /',
      'writing /',
      'writing /work/the-lending-library',
      'sample /',
      'sample /work/postmortem-template-kit',
      'long-text /',
    ],
    'section(lede).title',
    BANDS,
  ),
  ...repeatsOn(
    ['engineering /', 'engineering /work/shipyard', 'long-text /'],
    'section(works).title',
    BANDS,
  ),
  repeats('long-text /', 'practice.skills.items', BANDS),
  ...repeatsOn(['sample /', 'sample /work/postmortem-template-kit'], 'practice.skills.name', BANDS),
  ...repeatsOn(['sample /', 'sample /work/postmortem-template-kit'], 'work(writing).tags', BANDS),
  repeats('sample /', 'section(evidence).title', COUNTS),
  repeats('writing /', 'section(works).title', COUNTS),
  repeats('sample /', 'evidence(external-work).highlights.sub', COUNTS),
  repeats('complete /', 'identity.name', GITHUB),
  repeats('sample /', 'links.label', GITHUB),
  repeats('sample /', 'section(github).title', GITHUB),
  repeats('sample /', 'work(software).links.label', GITHUB),
  repeats('hidden-canary /', 'section(chronology).title', OWN_WORDS),
  repeats('sample /', 'evidence(external-work).buttonText', OWN_WORDS),
  repeats('academic /work/canopy-drought-memory', 'section(practice).title', OWN_WORDS),
  repeats('sample /work/postmortem-template-kit', 'section(works).title', OWN_WORDS),
  repeats('sample /work/postmortem-template-kit', 'work(image-series).title', OWN_WORDS),
  repeats(
    'sample /',
    'evidence(external-work).highlights.label',
    "An episode's number, the work's own figure, which this short value repeats.",
  ),
  repeats(
    'photography /',
    'evidence(external-work).categories',
    "A portal's foot shows its link's address where it has no label of its own, which this value repeats.",
  ),
  repeats('sample /', 'chronology(project).description', FORK),
];
