import assert from 'node:assert/strict';
import test from 'node:test';
import { MANIFEST, renderInput, sampleInput } from './__tests__/harness.test';

// The index's terms in a preview render (Studio v1.1, §5.4.2; the Phase 3 review's I3): the index
// shows a term once for every place it's written (a practice skill, a tool's name, a spine
// entry's skill, a work's tool, a group's name), and marks it where it's first written. Renaming
// that place leaves the others, so where several write it the marker is derived: Studio shows the
// cue and the reload decides, never a provisional name.

const [, BACK] = MANIFEST.routes.views;

/** How many places of the portfolio write `name`, as the index gathers its terms. */
function sourcesOf(input: ReturnType<typeof sampleInput>, name: string): number {
  const { practice, chronology, works } = input.portfolio;
  const count = (items: readonly string[] | undefined) =>
    (items ?? []).filter((item) => item.trim() === name).length;
  return (
    (practice?.skills ?? []).reduce((sum, group) => sum + count(group.items), 0) +
    (practice?.tools ?? []).reduce((sum, group) => sum + count(group.items.map((i) => i.name)), 0) +
    chronology.reduce((sum, entry) => sum + count(entry.skills), 0) +
    works.reduce((sum, work) => sum + count(work.tools), 0) +
    [...(practice?.skills ?? []), ...(practice?.tools ?? [])].filter((g) => g.name === name).length
  );
}

test("an index term several places write is marked derived, and one written once is marked as itself (the Phase 3 review's I3)", () => {
  const input = {
    ...sampleInput(undefined, undefined, { route: 'view', view: BACK!, params: {} }),
    marks: true as const,
  };
  const html = renderInput(input);
  const index = html.slice(html.indexOf('class="ix__terms"'));
  assert.ok(index.length < html.length, 'the sample has an index');
  // Each term's name, first in its entry's line: a headword's or a member's.
  const terms = [
    ...index.matchAll(/<li[^>]*><span><span data-studio-mark=""([^>]*)>([^<]*)<\/span>/g),
  ].flatMap(([, attributes, text]) =>
    /data-studio-field="(?:practice\.(?:skills|tools)|chronology|works)\[/.test(attributes!)
      ? [
          {
            text: text!.replace(/&amp;/g, '&'),
            derived: attributes!.includes('data-studio-derived'),
          },
        ]
      : [],
  );
  assert.ok(terms.length > 20, `${terms.length} terms marked`);
  const many = terms.filter(({ text }) => sourcesOf(input, text) > 1);
  assert.ok(many.length > 0, 'the sample writes some terms in several places');
  for (const term of terms) {
    assert.equal(term.derived, sourcesOf(input, term.text) > 1, term.text);
  }
});

test("a group's name several places write is marked derived wherever the index names it, a \"see\" reference's included (the fix-pass check's N3)", () => {
  const input = {
    ...sampleInput(undefined, undefined, { route: 'view', view: BACK!, params: {} }),
    marks: true as const,
  };
  const html = renderInput(input);
  const index = html.slice(html.indexOf('class="ix__terms"'));
  // Every marker of a practice group's name in the index: a headword's, or a "see" reference's.
  const names = [
    ...index.matchAll(
      /<span data-studio-mark=""([^>]*data-studio-field="practice\.(?:skills|tools)\[\d+\]\.name"[^>]*)>([^<]*)<\/span>/g,
    ),
  ].map(([, attributes, text]) => ({
    text: text!.replace(/&amp;/g, '&'),
    derived: attributes!.includes('data-studio-derived'),
  }));
  const many = names.filter(({ text }) => sourcesOf(input, text) > 1);
  // The sample's "Distributed systems" is a group and a spine entry's skill, and several terms
  // say "see Distributed systems".
  assert.ok(many.length > 1, `${many.length} group names several places write`);
  for (const name of names) {
    assert.equal(name.derived, sourcesOf(input, name.text) > 1, name.text);
  }
});
