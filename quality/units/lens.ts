// Lens's quality unit (#11, Slice 1, item 4), from pnpm register-variant. As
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

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a
// value that a word of the page's own, an address or a photograph's caption
// repeats, unmarked, each on its page. The field is marked where it shows.
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => ({ field, kind: 'unmarked', on, reason }));
const DESTINATIONS =
  "A destination's name in the header, the Menu and the index (Work, Writing, About, Contact) is the composition's own word, which this value repeats.";
const WHY =
  "Why a record fits the chosen reason (Featured work, In the press, Research), and the label of an archived work, are the composition's own words, which this value repeats.";
const ADDRESSES =
  'A link the owner gave no label shows its address, and the GitHub profile its username; both hold no field of words, and this value repeats them.';
const MEDIA =
  "A photograph's caption line, its own place and credit, repeats this value; media is edited with its placement.";
const NUMBERS = "An episode's number, which holds no words, is the same as this short value.";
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
    DESTINATIONS,
  ),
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
    DESTINATIONS,
  ),
  ...repeatsOn(
    ['engineering /', 'engineering /work/shipyard', 'long-text /'],
    'section(works).title',
    DESTINATIONS,
  ),
  ...repeatsOn(['long-text /'], 'practice.skills.items', DESTINATIONS),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'practice.skills.name',
    DESTINATIONS,
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'work(writing).tags',
    DESTINATIONS,
  ),
  ...repeatsOn(['design /'], 'section(works).title', WHY),
  ...repeatsOn(['hidden-canary /'], 'section(chronology).title', WHY),
  ...repeatsOn(['photography /', 'sample /', 'writing /'], 'section(evidence).title', WHY),
  ...repeatsOn(['academic /'], 'section(practice).title', WHY),
  ...repeatsOn(
    ['academic /', 'academic /work/canopy-drought-memory'],
    'section(evidence).title',
    ADDRESSES,
  ),
  ...repeatsOn(['mixed /'], 'links.label', ADDRESSES),
  ...repeatsOn(['complete /', 'hidden-canary /'], 'identity.name', ADDRESSES),
  ...repeatsOn(['photography /'], 'identity.name', MEDIA),
  ...repeatsOn(['photography /'], 'evidence(exhibition).location', MEDIA),
  ...repeatsOn(['sample /'], 'evidence(external-work).highlights.label', NUMBERS),
];
