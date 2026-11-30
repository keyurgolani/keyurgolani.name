// Swiss Signal's quality unit (#11, Slice 1, item 4), from pnpm register-variant. As
// for the fallback composition: under read-only a site page takes the
// visitor's display mode from the preference cookie (#19, Slice 4), never
// from the query the high-contrast row sets, so the row can't take there, and
// fails closed as an ignored emulation. The display-mode cells publish
// high-contrast in the site document instead. Remove this once the row sets
// the cookie.
import type { NotApplicable } from '../../tests/quality/lib/registration';

export const notApplicable: readonly NotApplicable[] = [
  {
    match: { row: 'high-contrast' },
    reason:
      "Under read-only a site page reads the visitor's display mode from the preference cookie, not the query the row sets; the display-mode cells publish high-contrast in the site document, and the primitives run in it through the tuples that publish it.",
  },
];

// Its home slice is its own (variants-10 brief §5.1, P1), so the distinct
// design guards hold it to every other composition: no `distinct` line.

// Its phase 2 is in: every core kind renders bespoke on home, and its own
// case-study page (routes.work bespoke), so coverage and the outline sweep
// hold it as complete: no `coverage` or `outlineKnown` line.

// The content sweep's rulings (apps/web/src/server/content-sweep.test.tsx):
// what this composition leaves out of what the owner wrote, on purpose.
export const contentRuled = [
  {
    field: 'section(hero).greeting',
    reason:
      "The first view leads with the thesis (variants-10 brief N5), and a greeting survives only where the report specifies one, Aurora's eyebrow and Flux's first headline line, so this composition sets none.",
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value the
// composition's own words, an address or the media repeat, unmarked, each on its page.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const ADDRESSES =
  "The contact rows print each link's address, and a link prints its address on paper, broken at its joints, which spells this value.";
const OWN_WORDS =
  "The part openers' words (Work, Writing, Record, About), the poster's Selected work, the crumb's Work, a skills line's Skills:, a medium word and a fold's count (\"3 essays\", \"4 skills\") are the composition's own words, which this value repeats.";
const FORK =
  'The composition\'s own words for a fork ("Grew out of" its parent) repeat this description\'s first words.';
export const marksRuled = [
  ...(
    [
      ['academic /', 'links.label'],
      ['consulting /', 'links.label'],
      ['design /', 'links.label'],
      ['engineering /', 'links.label'],
      ['mixed /', 'links.label'],
      ['photography /', 'links.label'],
      ['rtl /', 'links.label'],
      ['sample /', 'links.label'],
      ['writing /', 'links.label'],
      ['music /', 'contact.links.label'],
      ['rtl /', 'contact.links.label'],
      ['sample /', 'work(software).links.label'],
      ['academic /', 'evidence(publication).authors'],
      ['sample /', 'identity.email'],
      ['complete /', 'identity.name'],
      ['hidden-canary /', 'identity.name'],
      ['music /', 'identity.name'],
      ['sample /', 'work(writing).publication'],
      ['writing /', 'work(writing).publication'],
      ['sample /', 'work(writing).tags'],
      ['sample /', 'evidence(external-work).categories'],
    ] as const
  ).map(([on, field]) => repeats(on, field, ADDRESSES)),
  ...(
    [
      ['hidden-canary /', 'section(chronology).title'],
      ['sample /', 'section(evidence).title'],
      ['long-text /', 'section(lede).title'],
      ['large /', 'section(practice).title'],
      ['long-text /', 'section(practice).title'],
      ['design /', 'section(practice).title'],
      ['academic /', 'section(practice).title'],
      ['engineering /', 'section(practice).title'],
      ['sample /', 'section(practice).title'],
      ['academic /work/canopy-drought-memory', 'section(practice).title'],
      ['missing-media /', 'section(works).title'],
      ['writing /', 'section(works).title'],
      ['design /', 'section(works).title'],
      ['engineering /', 'section(works).title'],
      ['long-text /', 'section(works).title'],
      ['engineering /work/shipyard', 'section(works).title'],
      ['long-text /', 'practice.skills.items'],
      ['sample /', 'practice.skills.name'],
      ['sample /work/postmortem-template-kit', 'practice.skills.name'],
      ['sample /work/postmortem-template-kit', 'work(writing).tags'],
    ] as const
  ).map(([on, field]) => repeats(on, field, OWN_WORDS)),
  ...repeatsOn(
    [
      'engineering /',
      'engineering /work/shipyard',
      'sample /',
      'sample /work/postmortem-template-kit',
      'sparse /',
      'writing /',
      'writing /work/the-lending-library',
    ],
    'section(lede).title',
    OWN_WORDS,
  ),
  repeats(
    'sample /',
    'evidence(external-work).buttonText',
    "An episode table's Listen, the composition's own word for its audio, repeats this button's text.",
  ),
  repeats(
    'sample /',
    'evidence(external-work).highlights.sub',
    "A fold's count, \"3 episodes\", the composition's own words, repeats this figure's words.",
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'evidence(external-work).highlights.label',
    "An episode's number, All work's count and a part's number in the case (24, 8) repeat a figure of a record's.",
  ),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'identity.name',
    "A photograph's credit, the media's own, names the owner, shown and marked in the masthead.",
  ),
  repeats(
    'photography /',
    'evidence(exhibition).location',
    "A photograph's caption line, the media's own, names where it was taken, which this value repeats.",
  ),
  repeats('sample /', 'chronology(project).description', FORK),
];
