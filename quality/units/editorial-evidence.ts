// Editorial Evidence's quality unit (#11, Slice 1, item 4; #13). As for the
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
      'The thesis opens the page, not a hello: the hero shows neither its greeting nor its avatar (renderers/hero.tsx).',
  },
];

// The mark sweep's rulings (apps/web/src/server/mark-sweep-run.test.tsx): a short value a page
// shows nowhere as its field, which the page's own words or an address repeat, each on its page.
const repeats = (on: string, field: string, reason: string) => ({ field, on, reason });
export const marksRuled = [
  repeats(
    'academic /work/canopy-drought-memory',
    'section(practice).title',
    "The citation names the work's medium, Research, which is also the title of a section this page doesn't show.",
  ),
  repeats(
    'design /work/the-water-beneath-the-dashboard',
    'section(practice).title',
    "The running head names the chapter Practice, the title of a section this page doesn't show.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'section(practice).title',
    "The running head names the chapter Practice, the title of a section this page doesn't show.",
  ),
  repeats(
    'design /work/the-water-beneath-the-dashboard',
    'practice.skills.name',
    "The running head names the chapter Practice, which a skill group this page doesn't show is called too.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'practice.skills.name',
    "The page says Writing as a medium, which a skill group this page doesn't show is called too.",
  ),
  repeats(
    'design /work/the-water-beneath-the-dashboard',
    'evidence(metric).statement',
    "A figure with no title is labelled by its key, which spells the statement this page doesn't show.",
  ),
  repeats(
    'engineering /work/shipyard',
    'links.label',
    "The work's own address prints its host, which the owner's links, not on this page, use as their label.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'links.label',
    "The work's address prints github.com, which an owner's link this page doesn't show is labelled.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'work(software).links.label',
    "The work's address prints github.com, which another work's link this page doesn't show is labelled.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'work(software).title',
    "The work's address ends in its slug, which spells its title, shown and marked in the page's heading.",
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'practice.tools.items.version',
    "The Contents sheet numbers its first entry 1.1, which a tool this page doesn't show has as its version.",
  ),
  repeats(
    'sample /',
    'work(writing).tags',
    'A medium the page names, Writing, is also a tag of a work, and the composition shows no tags.',
  ),
  repeats(
    'sample /work/postmortem-template-kit',
    'work(writing).tags',
    'The page names the medium Writing and prints an address, which two tags of another work repeat; it shows no tags.',
  ),
  repeats(
    'photography /',
    'evidence(exhibition).location',
    "A photograph's caption names where it was taken, the exhibition's city, which this page doesn't show.",
  ),
  repeats(
    'photography /work/harbors',
    'evidence(exhibition).location',
    "A photograph's caption names where it was taken, the exhibition's city, which this page doesn't show.",
  ),
];
