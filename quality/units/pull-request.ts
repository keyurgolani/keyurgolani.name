// Pull Request's quality unit (#11, Slice 1, item 4), from pnpm register-variant. As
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

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a value the review's
// own names spell or its words repeat, unmarked, each on its page.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const FILES =
  "A file's path (`works/<organization>/<slug>.md`, the tree's directories, Fold's name) is the composition's, from the work's slug and organization or its section's id, which this value spells; the work's words are marked in its diff.";
const CHECKS =
  "A check's name (`<type>/<id>`, a CI job's) is the composition's, from the record's id, which this value spells; the record's words are marked in its check.";
const BRANCH =
  "The head branch (`<login>/join`) is the composition's, from the GitHub login or the owner's name, which this value spells.";
const ADDRESSES =
  'An address shown as itself (a link with no label, a DOI or PDF address, a source URL) holds words this value repeats; addresses are never marked.';
const WORDS =
  "The review's own words (the tabs' Conversation, About, Contact and Work and writing; trailer labels such as Skills: and Awards:; Author, Author note, Source; github.com/) are the composition's, which this value repeats.";
const NAMES =
  "The review's own names and words (a file's path, a check's name, the tabs' words) spell or repeat this value on this page.";
const MEDIA =
  "A photograph's caption line, the media's own place, repeats this value; the kit's placed media is the placement's.";
const NUMBERS = "A diff's line number, the composition's, which this short value repeats.";
export const marksRuled = [
  repeats('design /', 'chronology(project).title', FILES),
  repeats('consulting /', 'evidence(client).title', FILES),
  repeats('consulting /', 'evidence(testimonial).source.organization', FILES),
  repeats('sample /', 'practice.skills.items', FILES),
  ...repeatsOn(
    [
      'complete /',
      'design /',
      'engineering /work/shipyard',
      'large /',
      'missing-media /',
      'photography /',
      'photography /work/harbors',
      'sparse /',
    ],
    'section(works).title',
    FILES,
  ),
  repeats('sample /', 'work(audio-video).series', FILES),
  ...repeatsOn(['complete /', 'sample /'], 'work(audio-video).title', FILES),
  ...repeatsOn(
    [
      'complete /',
      'large /',
      'missing-media /',
      'photography /',
      'photography /work/harbors',
      'sample /',
    ],
    'work(image-series).title',
    FILES,
  ),
  repeats('design /', 'work(interface).title', FILES),
  ...repeatsOn(['complete /', 'music /', 'sample /'], 'work(music).title', FILES),
  repeats('complete /', 'work(object).title', FILES),
  ...repeatsOn(
    ['academic /', 'academic /work/canopy-drought-memory', 'design /'],
    'work(research).title',
    FILES,
  ),
  repeats('complete /', 'work(software).organization', FILES),
  ...repeatsOn(
    [
      'complete /',
      'engineering /',
      'engineering /work/shipyard',
      'large /',
      'long-text /',
      'missing-media /',
      'sample /',
      'sample /work/postmortem-template-kit',
      'sparse /',
    ],
    'work(software).title',
    FILES,
  ),
  repeats('consulting /', 'work(system).organization', FILES),
  ...repeatsOn(
    ['design /', 'design /work/the-water-beneath-the-dashboard'],
    'work(system).title',
    FILES,
  ),
  ...repeatsOn(
    [
      'complete /',
      'design /',
      'hidden-canary /',
      'long-text /',
      'sample /',
      'writing /',
      'writing /work/the-lending-library',
    ],
    'work(writing).title',
    FILES,
  ),
  ...repeatsOn(
    [
      'academic /',
      'academic /work/canopy-drought-memory',
      'complete /',
      'photography /',
      'sample /',
      'sample /work/postmortem-template-kit',
    ],
    'evidence(award).title',
    CHECKS,
  ),
  ...repeatsOn(
    ['complete /', 'complete /work/project-name', 'consulting /work/lumen-health-migration'],
    'evidence(client).title',
    CHECKS,
  ),
  repeats('complete /', 'evidence(exhibition).title', CHECKS),
  repeats('photography /', 'evidence(external-work).categories', CHECKS),
  ...repeatsOn(['complete /', 'photography /'], 'evidence(external-work).title', CHECKS),
  repeats('sample /', 'evidence(external-work).urlLabel', CHECKS),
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
    CHECKS,
  ),
  repeats('sample /', 'evidence(patent).inventors', CHECKS),
  repeats('complete /', 'evidence(patent).title', CHECKS),
  ...repeatsOn(
    [
      'complete /',
      'photography /',
      'photography /work/harbors',
      'writing /',
      'writing /work/the-lending-library',
    ],
    'evidence(press).title',
    CHECKS,
  ),
  repeats('sample /', 'evidence(publication).awards', CHECKS),
  ...repeatsOn(
    ['academic /', 'academic /work/canopy-drought-memory', 'complete /'],
    'evidence(publication).title',
    CHECKS,
  ),
  repeats('complete /', 'evidence(recording).title', CHECKS),
  ...repeatsOn(['complete /', 'complete /work/project-name'], 'evidence(repository).title', CHECKS),
  ...repeatsOn(['academic /', 'complete /', 'sample /'], 'evidence(talk).title', CHECKS),
  ...repeatsOn(
    [
      'complete /',
      'consulting /',
      'consulting /work/lumen-health-migration',
      'missing-media /',
      'sample /',
      'writing /',
    ],
    'evidence(testimonial).source.name',
    CHECKS,
  ),
  repeats(
    'consulting /work/lumen-health-migration',
    'evidence(testimonial).source.organization',
    CHECKS,
  ),
  ...repeatsOn(
    ['consulting /', 'photography /', 'photography /work/harbors'],
    'section(evidence).title',
    CHECKS,
  ),
  repeats('sample /', 'work(audio-video).guests', CHECKS),
  repeats('consulting /work/lumen-health-migration', 'work(system).organization', CHECKS),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'evidence(press).title',
    BRANCH,
  ),
  ...repeatsOn(
    ['academic /', 'academic /work/canopy-drought-memory'],
    'evidence(publication).authors',
    BRANCH,
  ),
  repeats('sample /', 'evidence(publication).title', BRANCH),
  ...repeatsOn(
    [
      'academic /',
      'academic /work/canopy-drought-memory',
      'complete /',
      'complete /work/project-name',
      'consulting /',
      'consulting /work/lumen-health-migration',
      'design /',
      'design /work/the-water-beneath-the-dashboard',
      'hidden-canary /',
      'identity-only /',
      'large /',
      'long-text /',
      'missing-media /',
      'mixed /',
      'music /',
      'photography /',
      'photography /work/harbors',
      'rtl /',
      'sparse /',
      'writing /',
      'writing /work/the-lending-library',
    ],
    'identity.name',
    BRANCH,
  ),
  ...repeatsOn(['writing /', 'writing /work/the-lending-library'], 'meta.title', BRANCH),
  ...repeatsOn(
    ['academic /', 'academic /work/canopy-drought-memory'],
    'evidence(publication).doi',
    ADDRESSES,
  ),
  repeats('sample /', 'identity.email', ADDRESSES),
  repeats('design /', 'links.label', ADDRESSES),
  ...repeatsOn(
    ['academic /', 'academic /work/canopy-drought-memory'],
    'section(evidence).title',
    ADDRESSES,
  ),
  ...repeatsOn(['sample /', 'writing /'], 'work(writing).publication', ADDRESSES),
  repeats('long-text /', 'practice.skills.items', WORDS),
  repeats('sample /', 'practice.skills.name', WORDS),
  repeats('hidden-canary /', 'section(chronology).title', WORDS),
  ...repeatsOn(
    ['consulting /', 'design /', 'engineering /', 'long-text /', 'sparse /', 'writing /'],
    'section(contact).title',
    WORDS,
  ),
  repeats('sample /', 'section(evidence).title', WORDS),
  ...repeatsOn(
    ['engineering /', 'long-text /', 'sample /', 'sparse /', 'writing /'],
    'section(lede).title',
    WORDS,
  ),
  ...repeatsOn(['engineering /', 'sample /'], 'section(practice).title', WORDS),
  ...repeatsOn(['engineering /', 'long-text /'], 'section(works).title', WORDS),
  ...repeatsOn(['engineering /', 'sample /'], 'work(software).links.label', WORDS),
  ...repeatsOn(
    [
      'engineering /',
      'engineering /work/shipyard',
      'sample /',
      'sample /work/postmortem-template-kit',
    ],
    'work(software).role',
    WORDS,
  ),
  repeats('sample /', 'evidence(external-work).categories', NAMES),
  repeats('sample /', 'evidence(external-work).title', NAMES),
  repeats('sample /', 'links.label', NAMES),
  repeats('sample /', 'section(works).title', NAMES),
  repeats('sample /', 'work(writing).tags', NAMES),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'evidence(exhibition).location',
    MEDIA,
  ),
  ...repeatsOn(
    ['sample /', 'sample /work/postmortem-template-kit'],
    'evidence(external-work).highlights.label',
    NUMBERS,
  ),
];
