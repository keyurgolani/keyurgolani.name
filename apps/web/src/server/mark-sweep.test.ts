import test from 'node:test';
import assert from 'node:assert/strict';
import { markProblems, markedRuns, stripMarks, type MarkProblem } from './mark-sweep';
import { rulingProblems, type Authored } from './sweep-text';
import type { SweepPage } from './sweep-pages';

// The mark sweep's reading (Studio v1.1, §5.4.2), on markup written here: the text runs of a
// marked render with the markers around each, and what's wrong with a page's markers against
// the authored strings. mark-sweep-run.test.tsx runs it over every composition.

const page = (html: string, workId: string | null = null): SweepPage => ({
  route: '/',
  html,
  workId,
  composition: 'a-composition',
});
const at = (path: string, text: string, field = path.replace(/\[[^\]]*\]/g, '')): Authored => ({
  path,
  field,
  text,
});
const kinds = (problems: readonly MarkProblem[]) =>
  problems.map(({ kind, address }) => `${kind} ${address}`);

test('markedRuns: each text run, with the field and item markers around it', () => {
  assert.deepEqual(
    markedRuns('<p data-studio-field="identity.name">Rowan <b>Ito</b></p><p>Rowan Ito</p>'),
    [
      { text: 'Rowan', fields: ['identity.name'], items: [] },
      { text: 'Ito', fields: ['identity.name'], items: [] },
      { text: 'Rowan Ito', fields: [], items: [] },
    ],
  );
  assert.deepEqual(
    markedRuns(
      '<ul><li data-studio-item="links[0]"><a href="/x" data-studio-field="links[0].label">Mail</a></li></ul>',
    ),
    [{ text: 'Mail', fields: ['links[0].label'], items: ['links[0]'] }],
  );
});

test("markedRuns skips script, style, template and noscript; decodes react-dom's five entities; knows void elements and quoted >", () => {
  assert.deepEqual(
    markedRuns(
      [
        '<script>var a = "<p>no</p>";</script>',
        '<style>p > b { color: red }</style>',
        '<template><p>no</p></template>',
        '<noscript><p>no</p></noscript>',
        '<p data-studio-field="identity.name" title="a > b">A &amp; B &lt;C&gt; &quot;D&quot; E&#x27;s</p>',
        '<img src="/a.png" alt="x"/><br/><input value="v">',
        '<p>After</p>',
      ].join(''),
    ),
    [
      { text: 'A & B <C> "D" E\'s', fields: ['identity.name'], items: [] },
      { text: 'After', fields: [], items: [] },
    ],
  );
});

test("markedRuns counts a section's root as its item, so a section's fields have their record", () => {
  assert.deepEqual(
    markedRuns(
      '<section data-section-id="top"><h2 data-studio-field="sections[top].title">Hello</h2></section>',
    ),
    [{ text: 'Hello', fields: ['sections[top].title'], items: ['sections[top]'] }],
  );
});

test('unmarked: an authored string shown in an unmarked run, by its words as one sequence', () => {
  const name = at('identity.name', 'Rowan Ito');
  assert.deepEqual(kinds(markProblems(page('<p>Rowan Ito</p>'), [name])), [
    'unmarked identity.name',
  ]);
  // Punctuation reads as spaces, case is ignored, and the run may hold more words.
  assert.deepEqual(kinds(markProblems(page('<p>By ROWAN, ito.</p>'), [name])), [
    'unmarked identity.name',
  ]);
  // The words out of order, or split by another word, don't count.
  assert.deepEqual(kinds(markProblems(page('<p>Ito Rowan, Rowan and Ito</p>'), [name])), []);
  // A string of 3 characters or fewer counts only where the run is just it.
  const short = at('practice.skills[0]', 'UX');
  assert.deepEqual(kinds(markProblems(page('<p>UX writing</p>'), [short])), []);
  assert.deepEqual(kinds(markProblems(page('<p>ux</p>'), [short])), [
    'unmarked practice.skills[0]',
  ]);
  // Inside any field marker, a run never counts.
  assert.deepEqual(
    kinds(
      markProblems(page('<p data-studio-field="identity.title">Rowan Ito</p>'), [
        name,
        at('identity.title', 'Rowan Ito'),
      ]),
    ),
    [],
  );
});

test("mismatch: a marker that doesn't hold its field's text, doesn't parse, or names no authored string", () => {
  const name = at('identity.name', 'Rowan Ito');
  assert.deepEqual(
    kinds(markProblems(page('<p data-studio-field="identity.name">Lisbon</p>'), [name])),
    ['mismatch identity.name'],
  );
  assert.deepEqual(
    kinds(markProblems(page('<p data-studio-field="identity[0">Rowan Ito</p>'), [name])),
    ['mismatch identity[0'],
  );
  assert.deepEqual(
    kinds(markProblems(page('<p data-studio-field="identity.pronouns">she/her</p>'), [name])),
    ['mismatch identity.pronouns'],
  );
  // A marker holds its field by the value's first 24 normalized characters, so a cut shows: its
  // text is the composition's, derived.
  const summary = at(
    'works[atlas].summary',
    'A long summary of the atlas project, cut short by the card that shows it.',
  );
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<article data-studio-item="works[atlas]"><p data-studio-field="works[atlas].summary" data-studio-derived="">A long summary of the atlas…</p></article>',
        ),
        [summary],
      ),
    ),
    [],
  );
  // Markdown by its words, across the elements it renders as.
  const body = at('sections[top].body', 'Some **bold** words and a [link](https://x.test) here.');
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<section data-section-id="top"><div data-studio-field="sections[top].body"><p>Some <strong>bold</strong> words and a <a href="https://x.test">link</a> here.</p></div></section>',
        ),
        [body],
      ),
    ),
    [],
  );
});

test('nested: a field marker inside a field marker', () => {
  const problems = markProblems(
    page(
      '<p data-studio-field="identity.name">Rowan <span data-studio-field="identity.title">Ito</span></p>',
    ),
    [at('identity.name', 'Rowan'), at('identity.title', 'Ito')],
  );
  assert.deepEqual(kinds(problems), ['nested identity.title']);
  assert.match(problems[0]!.detail, /identity\.name/);
});

test("no-item: a field needs the item marker for each index in its address, and its record off the record's own page", () => {
  const label = at('links[0].label', 'Mail');
  assert.deepEqual(
    kinds(markProblems(page('<a data-studio-field="links[0].label">Mail</a>'), [label])),
    ['no-item links[0].label'],
  );
  assert.deepEqual(
    kinds(
      markProblems(
        page('<a data-studio-item="links[0]" data-studio-field="links[0].label">Mail</a>'),
        [label],
      ),
    ),
    [],
  );
  // A text line needs its owner, not itself.
  const skill = at('practice.skills[2]', 'Typesetting');
  assert.deepEqual(
    kinds(
      markProblems(page('<li data-studio-field="practice.skills[2]">Typesetting</li>'), [skill]),
    ),
    [],
  );
  const highlight = at('works[atlas].highlights[1]', 'Shipped the atlas');
  const marked =
    '<li data-studio-item="works[atlas].highlights[1]"><span data-studio-field="works[atlas].highlights[1]">Shipped the atlas</span></li>';
  // Off its page a work's field needs its record; on it, it doesn't.
  assert.deepEqual(kinds(markProblems(page(marked), [highlight])), [
    'no-item works[atlas].highlights[1]',
  ]);
  assert.deepEqual(kinds(markProblems(page(marked, 'atlas'), [highlight])), []);
  assert.deepEqual(
    kinds(
      markProblems(page(`<article data-studio-item="works[atlas]">${marked}</article>`), [
        highlight,
      ]),
    ),
    [],
  );
  // A section's root is its record.
  const title = at('sections[top].title', 'Hello there');
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<section data-section-id="top"><h2 data-studio-field="sections[top].title">Hello there</h2></section>',
        ),
        [title],
      ),
    ),
    [],
  );
  assert.deepEqual(
    kinds(
      markProblems(page('<h2 data-studio-field="sections[top].title">Hello there</h2>'), [title]),
    ),
    ['no-item sections[top].title'],
  );
});

test("left out: media documents and placements, which aren't text a click edits", () => {
  const strings = [
    at('works[atlas].cover.alt', 'A map of the coast'),
    at('works[atlas].media[0].caption', 'The coast at dawn'),
    at('identity.avatar.alt', 'Rowan smiling'),
    at('chronology[job].logo.alt', 'Acme logo'),
    at('meta.ogImage.alt', 'A card'),
    at('media[coast].alt', 'The coast'),
  ];
  const html = `<p>${strings.map(({ text }) => text).join('. ')}</p>`;
  assert.deepEqual(kinds(markProblems(page(html), strings)), []);
});

test("the reader decodes the numeric entities Markdown's HTML writes, as react-dom's five", () => {
  assert.deepEqual(markedRuns('<div><p>I&#39;ve been &#x2014; here &#8217;</p></div>'), [
    { text: "I've been \u2014 here \u2019", fields: [], items: [] },
  ]);
});

test('unmarked: a value of one or two words counts only in a run of at most three words more, so a tag in a paragraph never counts', () => {
  const tag = at('works[leith].tags[0]', 'cities');
  assert.deepEqual(
    kinds(
      markProblems(page('<p>I write about the cities I have lived in and the ones I left.</p>'), [
        tag,
      ]),
    ),
    [],
  );
  assert.deepEqual(kinds(markProblems(page('<p>Tagged cities</p>'), [tag])), [
    'unmarked works[leith].tags[0]',
  ]);
  const pronouns = at('identity.pronouns', 'they/them');
  assert.deepEqual(kinds(markProblems(page('<p>Lisbon. Pronouns they/them</p>'), [pronouns])), [
    'unmarked identity.pronouns',
  ]);
  // Three words or more count anywhere.
  const role = at('works[a].role', 'Fractional CTO for seed-stage teams');
  assert.deepEqual(
    kinds(
      markProblems(
        page('<p>She was a fractional CTO for seed-stage teams across the coast for years.</p>'),
        [role],
      ),
    ),
    ['unmarked works[a].role'],
  );
});

test('no-item: an item marker stands for the list items its address names above it, never for its record', () => {
  const name = at('practice.services[0].items[1].name', 'Audits');
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<li data-studio-item="practice.services[0].items[1]"><b data-studio-field="practice.services[0].items[1].name">Audits</b></li>',
        ),
        [name],
      ),
    ),
    [],
  );
  // links[10] is no item of links[1].
  const label = at('links[1].label', 'Mail');
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<li data-studio-item="links[10]"><a data-studio-field="links[1].label">Mail</a></li>',
        ),
        [label],
      ),
    ),
    ['no-item links[1].label'],
  );
  // A record needs its own marker: a line's item doesn't stand for it.
  const highlight = at('works[atlas].highlights[1]', 'Shipped the atlas');
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<li data-studio-item="works[atlas].highlights[1]"><span data-studio-field="works[atlas].highlights[1]">Shipped the atlas</span></li>',
        ),
        [highlight],
      ),
    ),
    ['no-item works[atlas].highlights[1]'],
  );
});

test("unmarked: a value of one or two words counts where it repeats unmarked, though the page marks it elsewhere; a coincidence is ruled on its page (the review's I4)", () => {
  const title = at('sections[contact].title', 'Contact');
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<nav><a href="#contact">Contact</a></nav><section data-section-id="contact"><h2 data-studio-field="sections[contact].title">Contact</h2></section>',
        ),
        [title],
      ),
    ),
    ['unmarked sections[contact].title'],
  );
  // Shown nowhere in its marker, it counts.
  assert.deepEqual(
    kinds(markProblems(page('<nav><a href="#contact">Contact</a></nav>'), [title])),
    ['unmarked sections[contact].title'],
  );
  // Three words or more count however often the page marks them.
  const tagline = at('identity.tagline', 'Maps and tides');
  assert.deepEqual(
    kinds(
      markProblems(
        page('<p data-studio-field="identity.tagline">Maps and tides</p><p>Maps and tides</p>'),
        [tagline],
      ),
    ),
    ['unmarked identity.tagline'],
  );
});

test("mismatch: a marker whose whole text starts its field's value holds it, so a thesis's first sentence under 24 characters is no mismatch", () => {
  const thesis = at(
    'practice.thesis',
    '**I make failure legible.** The rest of it follows here, at length.',
  );
  const held = (text: string, value = thesis) =>
    kinds(
      markProblems(
        page(
          `<h1><span data-studio-field="practice.thesis" data-studio-derived="">${text}</span></h1>`,
        ),
        [value],
      ),
    );
  assert.deepEqual(held('I make failure legible.'), []);
  // Part of a word doesn't: the start goes word for word.
  assert.deepEqual(held('I ma'), ['mismatch practice.thesis']);
  // It's the first sentence, or three words at least (the review's M4): one word isn't the value.
  assert.deepEqual(held('I make'), ['mismatch practice.thesis']);
  assert.deepEqual(held('I make failure'), []);
  assert.deepEqual(
    held('Hi.', at('practice.thesis', 'Hi. I make failure legible, at length.')),
    [],
  );
  // A sentence ends where the composition's own first sentence ends it: a CJK stop, with no space after.
  assert.deepEqual(
    held('これは日本語の文です。', at('practice.thesis', 'これは日本語の文です。二つ目の文です。')),
    [],
  );
});

test("verbatim: a marker of one text run that isn't its field's value word for word is flagged, unless the kit marks it derived; show waits for the reload there (the review's I3)", () => {
  const organization = at(
    'evidence[grant].organization',
    'Acme Inc',
    'evidence(award).organization',
  );
  const shown = (attributes: string, text = 'Acme Inc.') =>
    kinds(
      markProblems(
        page(
          `<article data-studio-item="evidence[grant]"><span data-studio-field="evidence[grant].organization"${attributes}>${text}</span></article>`,
        ),
        [organization],
      ),
    );
  assert.deepEqual(shown(''), ['verbatim evidence[grant].organization']);
  assert.deepEqual(shown(' data-studio-derived=""'), []);
  assert.deepEqual(shown('', 'Acme Inc'), [], 'word for word');
  assert.deepEqual(shown('', 'Acme  Inc'), [], 'spaces as the page squashes them');
  // Split across elements, show waits anyway: no run of one to hold.
  const tagline = at('identity.tagline', 'Maps and tides.');
  assert.deepEqual(
    kinds(
      markProblems(page('<p data-studio-field="identity.tagline">Maps <b>and</b> tides</p>'), [
        tagline,
      ]),
    ),
    [],
  );
});

test("reference: a marker that indexes a list of record ids the public view filters names no fixed place (the review's M10)", () => {
  const kinds2 = (html: string) =>
    kinds(
      markProblems(page(html), [], {
        sectionKind: (id) => ({ selected: 'works', facts: 'fun-facts' })[id],
      }),
    );
  assert.deepEqual(kinds2('<ul><li data-studio-item="featured[0]">Atlas</li></ul>'), [
    'reference featured[0]',
  ]);
  assert.ok(
    kinds2(
      '<section data-section-id="selected"><span data-studio-field="sections[selected].items[0]">atlas</span></section>',
    ).includes('reference sections[selected].items[0]'),
  );
  // A fun-facts section's items are its own lines; a record by its id is no index.
  assert.ok(
    !kinds2(
      '<section data-section-id="facts"><span data-studio-field="sections[facts].items[0]">Bakes</span></section>',
    ).some((problem) => problem.startsWith('reference')),
  );
  assert.deepEqual(kinds2('<article data-studio-item="works[atlas]">Atlas</article>'), []);
});

test('a mark ruling names its field, the kind of problem it rules and its reason, and may name the page it holds on; a content ruling may not', () => {
  const good = {
    field: 'section(practice).title',
    kind: 'unmarked',
    reason: 'A medium word on this page repeats the title.',
    on: 'academic /',
  };
  // A kind it rules, of the sweep's own (the review's I4).
  assert.deepEqual(rulingProblems([{ field: good.field, reason: good.reason }], 'marksRuled'), [
    'marksRuled[0].kind is the kind of problem it rules: unmarked, mismatch, nested, no-item, verbatim or reference',
  ]);
  assert.deepEqual(rulingProblems([{ ...good, kind: 'odd' }], 'marksRuled'), [
    'marksRuled[0].kind is the kind of problem it rules: unmarked, mismatch, nested, no-item, verbatim or reference',
  ]);
  // An unmarked ruling names its page: without one it would silence the field everywhere (N3).
  assert.deepEqual(
    rulingProblems([{ field: good.field, kind: 'unmarked', reason: good.reason }], 'marksRuled'),
    ['marksRuled[0].on names the page an unmarked ruling holds on, as "academic /work/canopy"'],
  );
  assert.deepEqual(
    rulingProblems([{ field: good.field, kind: 'mismatch', reason: good.reason }], 'marksRuled'),
    [],
    'another kind may hold everywhere',
  );
  // One field on one page may be ruled for two kinds.
  assert.deepEqual(rulingProblems([good, { ...good, kind: 'mismatch' }], 'marksRuled'), []);
  assert.deepEqual(rulingProblems([{ ...good, on: 'academic /work/canopy' }], 'marksRuled'), []);
  assert.deepEqual(rulingProblems([{ ...good, on: '' }], 'marksRuled'), [
    'marksRuled[0].on names a pair and a route, as "academic /work/canopy"',
  ]);
  assert.deepEqual(rulingProblems([{ field: good.field, reason: good.reason, on: 'academic /' }]), [
    'contentRuled[0] has unknown fields: on',
  ]);
  // The same field may be ruled on two pages.
  assert.deepEqual(
    rulingProblems(
      [
        { ...good, on: 'academic /' },
        { ...good, on: 'sample /' },
      ],
      'marksRuled',
    ),
    [],
  );
});

test("stripMarks takes a preview render's marks out: every data-studio- attribute, and each Mark span unwrapped, the page's own spans kept (the review's I5)", () => {
  assert.equal(
    stripMarks(
      '<p data-studio-field="identity.name" class="a">Rowan <span data-studio-mark="" data-studio-field="identity.pronouns" data-studio-derived="">she/her</span></p>' +
        '<span class="own" data-studio-field="x.y">kept</span><ul><li data-studio-item="links[0]"><span data-studio-mark=""><span data-studio-mark="" data-studio-item="a[0]">A</span>, B</span></li></ul>' +
        '<div data-studio-control="">C</div>',
    ),
    '<p class="a">Rowan she/her</p><span class="own">kept</span><ul><li>A, B</li></ul><div>C</div>',
  );
});

test("unmarked and mismatch: a part of the owner's prose, a sentence or three words, is shown marked as its field's, derived; a part left bare is flagged, a small cut isn't (the Phase 3 review's I5)", () => {
  const thesis = at(
    'practice.thesis',
    'I make failure legible. The systems I build turn incidents into lessons. Vol. 1 follows.',
  );
  // The rest after the first sentence, bare: flagged as a part shown unmarked.
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<h1 data-studio-field="practice.thesis" data-studio-derived="">I make failure legible.</h1><p>The systems I build turn incidents into lessons.</p>',
        ),
        [thesis],
      ),
    ),
    ['unmarked practice.thesis'],
  );
  // Marked with its field's address, derived: held, though it doesn't start the value.
  assert.deepEqual(
    markProblems(
      page(
        '<h1 data-studio-field="practice.thesis" data-studio-derived="">I make failure legible.</h1><p data-studio-field="practice.thesis" data-studio-derived="">The systems I build turn incidents into lessons.</p>',
      ),
      [thesis],
    ),
    [],
  );
  // Not derived, a later part is no value's words.
  assert.deepEqual(
    kinds(
      markProblems(
        page(
          '<p data-studio-field="practice.thesis">The systems I build turn incidents into lessons.</p>',
        ),
        [thesis],
      ),
    ),
    ['mismatch practice.thesis'],
  );
  // Below the floor: two words, or an abbreviation's or a number's "sentence", neither flagged
  // bare nor held marked.
  assert.deepEqual(markProblems(page('<p>The systems</p><p>1.</p><p>Vol.</p>'), [thesis]), []);
  assert.deepEqual(
    kinds(
      markProblems(
        page('<p data-studio-field="practice.thesis" data-studio-derived="">The systems</p>'),
        [thesis],
      ),
    ),
    ['mismatch practice.thesis'],
  );
  // A sentence of a few words counts: it ends at a stop and is more than a number.
  const short = at('contact.message', 'Write any time about the work. Yes, always.');
  assert.deepEqual(kinds(markProblems(page('<p>Yes, always.</p>'), [short])), [
    'unmarked contact.message',
  ]);
});
