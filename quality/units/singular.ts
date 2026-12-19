// Singular's quality unit (#11, Slice 1, item 4). As for the fallback
// composition: under read-only a site page takes the visitor's display mode
// from the preference cookie (#19, Slice 4), never from the query the
// high-contrast row sets, so the row can't take there, and fails closed as
// an ignored emulation. The display-mode cells publish high-contrast in the
// site document instead. Remove this once the row sets the cookie.
//
// No interaction is registered: Contents is the shared Dialog primitive,
// named "Contents" at every size, and the pager's keys only page while a
// panel's heading has focus, which a cell can't reach by name. The tester
// checks both from the template's "None registered" item. Singular's own
// checks (brief §5.7, step 9) run where a unit can't export them: keys only
// on panel headings, focus landing on the incoming heading, snap off under
// reduced motion, the bands on the other ground, and the 390 action stack,
// in tests/e2e/singular-pager.spec.ts.
import type { NotApplicable } from '../../tests/quality/lib/registration';

export const notApplicable: readonly NotApplicable[] = [
  {
    match: { row: 'high-contrast' },
    reason:
      "Under read-only a site page reads the visitor's display mode from the preference cookie, not the query the row sets; the display-mode cells publish high-contrast in the site document, and the primitives run in it through the tuples that publish it.",
  },
];

// Its home slice is its own (variants-10 brief §5.7, P1), so the distinct
// design guards hold it to every other composition, Swiss Signal and
// Horizontal Cinema first: no `distinct` line.

// Coverage: home renders every core kind itself and, from P2, the case-study
// page is its own (routes.work bespoke), so no coverage line.

// The content sweep's rulings (apps/web/src/server/content-sweep.test.tsx):
// what this composition leaves out of what the owner wrote, on purpose.
export const contentRuled = [
  {
    field: 'section(hero).greeting',
    reason:
      "The first view leads with the thesis (variants-10 brief N5), and a greeting survives only where the report specifies one, Aurora's eyebrow and Flux's first headline line, so this composition sets none.",
  },
  {
    field: 'section(hero).name',
    reason:
      "A true duplicate: the hero's name names the same person the page's one h1 already names, from the identity, at the top of panel 1 (SG-M1), and a second name over it would be the same answer twice.",
  },
  {
    field: 'section(cta).*Action.label',
    reason:
      "A true duplicate, per address: a call to action nested in the contact panel adds its actions to the panel's links, and each address shows once, under the first of his labels for it, in this order: his portfolio's links, his contact record's, the hero's calls to action, then the nested calls to action's; his email is the band, in a call to action's own words for it when one has them ('Email me'). So a later label for an address already shown, such as 'Download CV' for the CV his 'Resume' link names, is the one left out (model.test: every address once, under one of his labels).",
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value the
// composition's own words, a handle, a link's host or the media repeat, unmarked, each on its page.
const repeats = (on: string, field: string, reason: string) => ({
  field,
  kind: 'unmarked',
  on,
  reason,
});
/** One coincidence, ruled on each page it happens on. */
const repeatsOn = (pages: readonly string[], field: string, reason: string) =>
  pages.map((on) => repeats(on, field, reason));
const PANEL_WORDS =
  "The panels' and the index sentence's words (Best work, More work, About, Writing), a band's action ('See the work', 'Get in touch', 'Read talks and awards') and a work's medium word (Research, Essay) are the composition's own words, which this value repeats.";
const COUNTS =
  "A record row's count ('6 skills', '3 talks') is the composition's own words, which this value repeats.";
const HOSTS =
  "A link's host, the composition's own words for where a link goes (a band's destination, a note's address), which this value repeats.";
const GITHUB =
  "A GitHub section links '@' and the username 'on GitHub', the composition's words over a handle, which this value repeats.";
const CREDIT =
  "A photograph's credit, the media's own, names the owner, which this value repeats; the name is marked where the page shows it.";
export const marksRuled = [
  ...repeatsOn(
    ['engineering /', 'sample /', 'sparse /', 'writing /'],
    'section(lede).title',
    PANEL_WORDS,
  ),
  repeats('long-text /', 'section(lede).title', PANEL_WORDS),
  ...repeatsOn(
    ['engineering /', 'engineering /work/shipyard', 'long-text /'],
    'section(works).title',
    PANEL_WORDS,
  ),
  repeats('hidden-canary /', 'section(chronology).title', PANEL_WORDS),
  ...repeatsOn(
    ['academic /', 'photography /', 'writing /'],
    'section(evidence).title',
    PANEL_WORDS,
  ),
  repeats('engineering /', 'section(hero).ctas.label', PANEL_WORDS),
  repeats('academic /', 'section(practice).title', PANEL_WORDS),
  repeats('long-text /', 'practice.skills.items', PANEL_WORDS),
  repeats('sample /', 'practice.skills.name', PANEL_WORDS),
  repeats('large /', 'work(software).links.label', PANEL_WORDS),
  repeats('sample /', 'section(evidence).title', COUNTS),
  ...repeatsOn(
    ['consulting /', 'design /', 'engineering /', 'large /', 'long-text /', 'sample /'],
    'section(practice).title',
    COUNTS,
  ),
  ...repeatsOn(
    [
      'engineering /work/shipyard',
      'large /',
      'mixed /',
      'music /',
      'rtl /',
      'sample /work/postmortem-template-kit',
      'writing /',
    ],
    'links.label',
    HOSTS,
  ),
  repeats('sample /work/postmortem-template-kit', 'work(software).links.label', HOSTS),
  repeats('writing /', 'work(writing).publication', HOSTS),
  repeats('sample /work/postmortem-template-kit', 'work(writing).tags', HOSTS),
  repeats('sample /', 'work(writing).tags', PANEL_WORDS),
  ...repeatsOn(['complete /', 'hidden-canary /'], 'identity.name', GITHUB),
  repeats('sample /', 'links.label', GITHUB),
  repeats('sample /', 'section(github).title', GITHUB),
  repeats('sample /', 'work(software).links.label', GITHUB),
  ...repeatsOn(['photography /', 'photography /work/harbors'], 'identity.name', CREDIT),
];
