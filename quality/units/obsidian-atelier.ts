// Obsidian Atelier's quality unit (#11, Slice 1, item 4; #15). As for the
// fallback composition: under read-only a site page takes the visitor's
// display mode from the preference cookie (#19, Slice 4), never from the
// query the high-contrast row sets, so the row can't take there, and fails
// closed as an ignored emulation. The display-mode cells publish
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
      'The entrance has no greeting: the work is the picture, and the thesis is what the room says (entrance.tsx).',
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value the
// catalogue's own words, its numbers or an address repeat, unmarked, each on its page.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const GALLERY_WORDS =
  "The plan, the signage and the wall floors name the galleries Work, Writing, Practice, Record and Contact, the catalogue's own words, which this value repeats.";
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
    GALLERY_WORDS,
  ),
  ...repeatsOn(
    ['engineering /', 'engineering /work/shipyard', 'long-text /'],
    'section(works).title',
    GALLERY_WORDS,
  ),
  repeats('hidden-canary /', 'section(chronology).title', GALLERY_WORDS),
  repeats('long-text /', 'section(lede).title', GALLERY_WORDS),
  repeats('long-text /', 'practice.skills.items', GALLERY_WORDS),
  ...repeatsOn(
    [
      'design /',
      'design /work/the-water-beneath-the-dashboard',
      'sample /',
      'sample /work/postmortem-template-kit',
    ],
    'section(practice).title',
    GALLERY_WORDS,
  ),
  ...repeatsOn(
    [
      'design /',
      'design /work/the-water-beneath-the-dashboard',
      'sample /',
      'sample /work/postmortem-template-kit',
    ],
    'practice.skills.name',
    GALLERY_WORDS,
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'work(writing).tags',
    "The plan names the Writing gallery, and a room's links say Read the essay and print a work's address, the catalogue's own words, which this tag repeats.",
  ),
  ...repeatsOn(
    ['academic /', 'academic /work/canopy-drought-memory'],
    'section(practice).title',
    "A work's medium, Research, the catalogue's own word in its label and its sheet, repeats this title.",
  ),
  repeats(
    'design /',
    'section(works).title',
    "A work's credit says it's from the archive, the catalogue's own words, which this title repeats.",
  ),
  ...repeatsOn(
    ['writing /', 'writing /work/the-lending-library'],
    'work(writing).tags',
    "The room switch names a room by its work's title cut to fit, The Weather, which this tag repeats.",
  ),
  ...repeatsOn(
    ['complete /', 'hidden-canary /'],
    'identity.name',
    "The GitHub wall prints the account's handle, which spells the owner's name, shown and marked in the chrome.",
  ),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'identity.name',
    "A photograph's credit, the media's own, names the owner, shown and marked in the chrome.",
  ),
  repeats(
    'engineering /work/shipyard',
    'links.label',
    "The sources list a work's address, which spells a link's label of the owner's.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'work(software).title',
    "The sources list the work's address, which spells its title, shown and marked in the page's heading.",
  ),
  repeats(
    'sample /',
    'evidence(external-work).highlights.label',
    "A checklist's number and an episode's number, 8 and 24, repeat a figure of a record's.",
  ),
];
