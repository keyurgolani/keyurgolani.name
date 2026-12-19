// Spatial Bento's quality unit (#11, Slice 1, item 4; #16). As for the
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
const BOARD_WORDS =
  "The dock, the Menu, Contents and each board's label name the boards Practice, Writing, Record, About and Contact, the overview's first entry Selected work and the phone dock's cells Work and Contact, the composition's own words, which this value repeats.";
const ADDRESSES =
  "The Contact ledger prints a link's address, the email link's whole and every other's as its handle beside its name, which spells this value.";
const CUT_FIGURE =
  "A figure's label, cut from the sentence that states it (a highlight's or the outcomes' first words, \"Mean time to detect\"), is a small cut, the field's fallback: a click opens its record, where the field is whole (§5.4.2's cut-value policy).";
const CUT_TALLY =
  "A tally's words after its figure, the statement cut at its comma, are a small cut, the field's fallback: a click opens the record (§5.4.2's cut-value policy).";
export const marksRuled = [
  ...repeatsOn(
    ['consulting /', 'design /', 'engineering /', 'long-text /', 'sparse /', 'writing /'],
    'section(contact).title',
    BOARD_WORDS,
  ),
  ...repeatsOn(
    ['engineering /', 'long-text /', 'sample /', 'sparse /', 'writing /'],
    'section(lede).title',
    BOARD_WORDS,
  ),
  ...repeatsOn(['design /', 'sample /'], 'section(practice).title', BOARD_WORDS),
  ...repeatsOn(['design /', 'sample /'], 'practice.skills.name', BOARD_WORDS),
  repeats('long-text /', 'practice.skills.items', BOARD_WORDS),
  repeats('sample /', 'work(writing).tags', BOARD_WORDS),
  ...repeatsOn(['design /', 'engineering /', 'long-text /'], 'section(works).title', BOARD_WORDS),
  repeats(
    'sample /work/postmortem-template-kit',
    'section(works).title',
    "The case sheet names its last part Looking back, the composition's own words, which this title repeats.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'work(image-series).title',
    "The case sheet names its last part Looking back, the composition's own words, which this title repeats.",
  ),
  ...repeatsOn(
    ['academic /', 'consulting /', 'engineering /', 'photography /', 'rtl /', 'writing /'],
    'links.label',
    ADDRESSES,
  ),
  ...repeatsOn(['music /', 'rtl /'], 'contact.links.label', ADDRESSES),
  repeats('academic /', 'evidence(publication).authors', ADDRESSES),
  repeats('complete /', 'identity.email', ADDRESSES),
  repeats('music /', 'identity.name', ADDRESSES),
  repeats('writing /', 'work(writing).publication', ADDRESSES),
  ...repeatsOn(
    ['complete /', 'hidden-canary /'],
    'identity.name',
    "The GitHub tile prints the account's handle, which spells the owner's name, shown and marked in the hero.",
  ),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'identity.name',
    "A photograph's credit, the media's own, names the owner, shown and marked in the hero.",
  ),
  ...repeatsOn(
    ['photography /', 'photography /work/harbors'],
    'evidence(exhibition).location',
    "A photograph's caption line, the media's own, names where it was taken, which this value repeats.",
  ),
  repeats(
    'sample /',
    'evidence(external-work).highlights.label',
    "An episode's number, 24, repeats a figure of a record's.",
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
  repeats('sample /', 'evidence(metric).statement', CUT_TALLY),
];
