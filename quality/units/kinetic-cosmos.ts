// Kinetic Cosmos's quality unit (#11, Slice 1, item 4; #14). As for the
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
      "The opening leads with the thesis (F5), and the craft dossier's template smell 4, the small-name hero that opens on a greeting, rules the greeting out of it.",
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value the
// page's own words, its counts or an address repeat, unmarked, each on its page; and a ring's
// opening sentence, which the composition writes from the titles it holds.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const RING_WORDS =
  "The plates, the dock, the Index and the ring titles name the rings Work, Writing, Record and Personal and the closing Contact, the composition's own words, which this title repeats.";
const COUNT_WORDS =
  "A section's orbit rule and its ring's plate count what it holds (3 essays, 2 papers), the composition's own words, which the section's title repeats.";
const ADDRESS_WORDS =
  'A way to get in touch prints its address beside its name, which spells this value; the value is marked where the page shows it.';
const RING_SENTENCE =
  "A ring's opening sentence is the composition's own, written from the titles of the works it holds, capitalised and joined; each title is marked in its own section.";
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
    RING_WORDS,
  ),
  ...repeatsOn(
    ['engineering /', 'engineering /work/shipyard', 'long-text /'],
    'section(works).title',
    RING_WORDS,
  ),
  repeats('hidden-canary /', 'section(chronology).title', RING_WORDS),
  repeats('long-text /', 'section(lede).title', RING_WORDS),
  repeats('long-text /', 'practice.skills.items', RING_WORDS),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'practice.skills.name',
    RING_WORDS,
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'work(writing).tags',
    RING_WORDS,
  ),
  ...repeatsOn(['large /', 'missing-media /', 'writing /'], 'section(works).title', COUNT_WORDS),
  repeats('academic /', 'section(evidence).title', COUNT_WORDS),
  repeats(
    'photography /',
    'section(evidence).title',
    "The Writing ring's plate names what it holds, Press, the composition's own word, which the section's title repeats.",
  ),
  repeats(
    'sample /',
    'section(evidence).title',
    "The talks' and the awards' orbit rules count what they hold (3 talks, 2 awards), the composition's own words, which the sections' titles repeat.",
  ),
  repeats(
    'sample /',
    'section(works).title',
    "The essays' orbit rule counts what it holds (3 essays), the composition's own words, which the section's title repeats.",
  ),
  ...repeatsOn(
    ['academic /', 'consulting /', 'engineering /', 'photography /', 'sample /', 'writing /'],
    'links.label',
    ADDRESS_WORDS,
  ),
  repeats('academic /', 'evidence(publication).authors', ADDRESS_WORDS),
  ...repeatsOn(['complete /', 'sample /'], 'identity.email', ADDRESS_WORDS),
  ...repeatsOn(['sample /', 'writing /'], 'work(writing).publication', ADDRESS_WORDS),
  ...repeatsOn(
    ['long-text /', 'missing-media /', 'sample /', 'sparse /'],
    'work(software).title',
    RING_SENTENCE,
  ),
  repeats('consulting /', 'work(system).title', RING_SENTENCE),
  repeats('complete /', 'work(audio-video).series', RING_SENTENCE),
  ...repeatsOn(
    ['large /', 'long-text /'],
    'section(practice).title',
    "A ring's opening sentence names the skills, the composition's own words, which the section's title repeats.",
  ),
  repeats(
    'sample /',
    'section(practice).title',
    "A role's aside labels its skills Practice, the composition's own word, which the practice section's title repeats.",
  ),
  repeats(
    'sample /',
    'section(now).title',
    "The Personal ring's plate and opening sentence say Now, the composition's own word, which the section's title repeats.",
  ),
  repeats(
    'sample /',
    'section(fun-facts).title',
    "The Personal ring's opening sentence names a few facts off the page, the composition's own words, which the section's title repeats.",
  ),
  repeats(
    'sample /',
    'section(lede).title',
    "A work's fold says More about it, the composition's own words, which the About section's title repeats.",
  ),
  ...repeatsOn(
    ['sample /'],
    'section(github).title',
    "The GitHub band links All repositories on GitHub, the composition's own words, which the section's title repeats.",
  ),
  repeats(
    'sample /',
    'work(software).links.label',
    "The GitHub band links All repositories on GitHub, the composition's own words, which a work's link label repeats.",
  ),
  ...repeatsOn(
    ['sample /work/postmortem-template-kit'],
    'work(image-series).title',
    "The case study's stop Looking back from here, the composition's own words, repeats this title.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'section(works).title',
    "The case study's stop Looking back from here, the composition's own words, repeats this title.",
  ),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'identity.name',
    "A photograph's credit, the media's own, names the owner, shown and marked in the masthead.",
  ),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'evidence(exhibition).location',
    "A photograph's caption names where it was taken, the exhibition's city, the media's own words.",
  ),
  repeats(
    'sample /',
    'evidence(external-work).buttonText',
    "An episode's audio link says Listen to episode 24, the composition's own words, which a record's button repeats.",
  ),
  repeats(
    'sample /',
    'evidence(external-work).highlights.label',
    "An episode's number, 24, repeats a figure of a record's.",
  ),
  repeats(
    'sample /',
    'evidence(external-work).highlights.sub',
    "A podcast's orbit rule counts its 3 episodes, the composition's own words, which a record's figure repeats.",
  ),
];
