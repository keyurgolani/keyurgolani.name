// Terra Field's quality unit (#11, Slice 1, item 4), from pnpm register-variant. As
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

// The content sweep's rulings (apps/web/src/server/content-sweep.test.tsx):
// what this composition leaves out of what the owner wrote, on purpose.
export const contentRuled = [
  {
    field: 'section(hero).greeting',
    reason:
      'The kicker, the name and the current role at label size, stands where a greeting would (TF-M3), and the thesis leads (N5), so the greeting never shows.',
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value the
// composition's own words, a handle, a related plate's term or the media repeat, unmarked, each on
// its page.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const FIELD_WORDS =
  "The masthead's destinations and the fields' words (Work, Writing, About, Contact), Field notes, a medium word and a work's Listen or a count's noun are the composition's own words, which this value repeats.";
const RELATED =
  "A related plate says what two works share ('also TypeScript'), the composition's line over a value both hold, which this value repeats.";
export const marksRuled = [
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
    FIELD_WORDS,
  ),
  ...repeatsOn(
    [
      'engineering /',
      'engineering /work/shipyard',
      'sample /',
      'sample /work/postmortem-template-kit',
      'sparse /',
      'writing /',
      'writing /work/the-lending-library',
      'long-text /',
    ],
    'section(lede).title',
    FIELD_WORDS,
  ),
  ...repeatsOn(
    ['engineering /', 'engineering /work/shipyard', 'long-text /'],
    'section(works).title',
    FIELD_WORDS,
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'practice.skills.name',
    FIELD_WORDS,
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'work(writing).tags',
    FIELD_WORDS,
  ),
  repeats('long-text /', 'practice.skills.items', FIELD_WORDS),
  repeats('hidden-canary /', 'section(custom).title', FIELD_WORDS),
  repeats('academic /work/canopy-drought-memory', 'section(practice).title', FIELD_WORDS),
  repeats('sample /', 'evidence(external-work).buttonText', FIELD_WORDS),
  repeats('sample /', 'evidence(external-work).highlights.sub', FIELD_WORDS),
  repeats('sample /work/postmortem-template-kit', 'practice.skills.items', RELATED),
  repeats('sample /work/postmortem-template-kit', 'practice.tools.items.name', RELATED),
  repeats('sample /work/postmortem-template-kit', 'work(software).tools', RELATED),
  ...repeatsOn(
    ['complete /', 'hidden-canary /'],
    'identity.name',
    "The GitHub figure prints the account's handle, which spells the owner's name, shown and marked in the masthead.",
  ),
  repeats(
    'photography /',
    'identity.name',
    "A photograph's credit, the media's own, names the owner, shown and marked in the masthead.",
  ),
  repeats(
    'photography /',
    'evidence(exhibition).location',
    "A photograph's caption line, the media's own, names where it was taken, which this value repeats.",
  ),
];
