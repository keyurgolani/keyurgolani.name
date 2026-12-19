import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatNames, type RenderContext } from './sections/primitives';
import { RichText } from './sections/rich-text';
import { Heading, LinkText } from './sections/primitives';
import {
  addressFor,
  addresses,
  CONTROL_ATTRIBUTE,
  controlMark,
  COPY_ATTRIBUTE,
  DERIVED_ATTRIBUTE,
  derivedMark,
  fieldMark,
  itemMark,
  Mark,
  MARK_ATTRIBUTE,
  MarkedList,
  markProps,
  type MarkInput,
} from './studio-marks';

// tsx compiles JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

// A composition's marks for Studio's click to edit (contract 2.2, Studio v1.1, §5.4.2): an
// attribute in a preview render, nothing at all in a public one.

const pub = {};
const pre = { marks: true } as const;

test('in a public render the helpers add nothing: the HTML is what it was', () => {
  assert.equal(
    renderToStaticMarkup(
      <p {...fieldMark(pub, 'identity', 'name')}>
        <Mark input={pub} at={['identity', 'pronouns']}>
          she/her
        </Mark>
      </p>,
    ),
    '<p>she/her</p>',
  );
  assert.deepEqual(itemMark(pub, 'links', 0), {});
  assert.equal(addressFor(pub, 'links', 0), null);
  // An island's props hold no address, not even a null one (the Phase 3 review's I4).
  assert.deepEqual(addresses({ field: addressFor(pub, 'links', 0, 'label'), item: null }), {});
  assert.deepEqual(markProps(null), {});
  assert.deepEqual(markProps(null, null), {});
});

test('in a preview render they mark the element with its address, and Mark wraps mixed text in a span', () => {
  assert.equal(
    renderToStaticMarkup(
      <p {...fieldMark(pre, 'identity', 'name')}>
        <Mark input={pre} at={['identity', 'pronouns']}>
          she/her
        </Mark>
      </p>,
    ),
    '<p data-studio-field="identity.name"><span data-studio-mark="" data-studio-field="identity.pronouns">she/her</span></p>',
  );
  assert.deepEqual(itemMark(pre, 'links', 0), { 'data-studio-item': 'links[0]' });
  assert.deepEqual(fieldMark(pre, 'works', 'atlas', 'highlights', 1), {
    'data-studio-field': 'works[atlas].highlights[1]',
  });
  // A client island takes the address from its server parent, as text.
  assert.equal(addressFor(pre, 'links', 0), 'links[0]');
  assert.deepEqual(
    addresses({ field: addressFor(pre, 'links', 0, 'label'), item: addressFor(pub, 'links', 0) }),
    { field: 'links[0].label' },
  );
  assert.deepEqual(markProps('links[0].label', 'links[0]'), {
    'data-studio-field': 'links[0].label',
    'data-studio-item': 'links[0]',
  });
});

test('RichText carries a field marker on its own root in a preview render, and nothing in a public one', () => {
  const html = (input: MarkInput) =>
    renderToStaticMarkup(
      <RichText
        source="Some **bold** words."
        field={fieldMark(input, 'works', 'atlas', 'summary')}
      />,
    );
  assert.equal(
    html({}),
    '<div class="pf-rich-text"><p>Some <strong>bold</strong> words.</p>\n</div>',
  );
  assert.equal(
    html({ marks: true }),
    '<div class="pf-rich-text" data-studio-field="works[atlas].summary"><p>Some <strong>bold</strong> words.</p>\n</div>',
  );
  assert.equal(
    renderToStaticMarkup(
      <RichText
        inline
        source="A *line*"
        field={fieldMark({ marks: true }, 'identity', 'tagline')}
      />,
    ),
    '<span class="pf-rich-text" data-studio-field="identity.tagline">A <em>line</em></span>',
  );
});

test('MarkedList says a list as formatNames does, the same string in a public render, each name marked in a preview one', () => {
  const ctx = { formatLocale: 'en' } as RenderContext;
  const names = [
    { text: 'Papers', at: ['sections', 'papers', 'title'] as const },
    { text: 'Talks', at: ['sections', 'talks', 'title'] as const },
    {
      text: 'Awards',
      at: ['sections', 'awards', 'title'] as const,
      item: ['sections', 'awards'] as const,
    },
  ];
  assert.equal(
    renderToStaticMarkup(
      <p>
        <MarkedList input={{}} ctx={ctx} names={names} />
      </p>,
    ),
    `<p>${formatNames(['Papers', 'Talks', 'Awards'], ctx)}</p>`,
  );
  assert.equal(
    renderToStaticMarkup(
      <p>
        <MarkedList input={{ marks: true }} ctx={ctx} names={names} />
      </p>,
    ),
    '<p><span data-studio-mark="" data-studio-field="sections[papers].title">Papers</span>, <span data-studio-mark="" data-studio-field="sections[talks].title">Talks</span>, and <span data-studio-mark="" data-studio-field="sections[awards].title" data-studio-item="sections[awards]">Awards</span></p>',
  );
});

test('a MarkedList name made of several fields shows its own node in a preview render, its text in a public one', () => {
  const ctx = { formatLocale: 'en' } as RenderContext;
  const names = [
    {
      text: 'Shipped it on time',
      node: (
        <>
          <Mark input={{ marks: true }} at={['evidence', 'e', 'highlights', 0, 'label']}>
            Shipped it
          </Mark>{' '}
          <Mark input={{ marks: true }} at={['evidence', 'e', 'highlights', 0, 'sub']}>
            on time
          </Mark>
        </>
      ),
      item: ['evidence', 'e', 'highlights', 0] as const,
    },
  ];
  assert.equal(
    renderToStaticMarkup(<MarkedList input={{}} ctx={ctx} names={names} />),
    'Shipped it on time',
  );
  assert.equal(
    renderToStaticMarkup(<MarkedList input={{ marks: true }} ctx={ctx} names={names} />),
    '<span data-studio-mark="" data-studio-item="evidence[e].highlights[0]"><span data-studio-mark="" data-studio-field="evidence[e].highlights[0].label">Shipped it</span> <span data-studio-mark="" data-studio-field="evidence[e].highlights[0].sub">on time</span></span>',
  );
});

test("a Mark is a span of the preview's alone, tagged so a paint check tells it from the page's own spans: with an item, or with neither, for a wrapper", () => {
  const pre = { marks: true } as const;
  assert.equal(
    renderToStaticMarkup(
      <Mark input={pre} at={['works', 'a', 'title']} item={['works', 'a']}>
        Atlas
      </Mark>,
    ),
    '<span data-studio-mark="" data-studio-field="works[a].title" data-studio-item="works[a]">Atlas</span>',
  );
  assert.equal(
    renderToStaticMarkup(<Mark input={pre}>, CEO</Mark>),
    '<span data-studio-mark="">, CEO</span>',
  );
  assert.equal(
    renderToStaticMarkup(
      <Mark input={{}} item={['works', 'a']}>
        Atlas
      </Mark>,
    ),
    'Atlas',
  );
  assert.equal(MARK_ATTRIBUTE, 'data-studio-mark');
});

test("a marker whose text the composition derives from its value says so, a control of the page's own says so, in a preview render alone (the review's I2 and I3)", () => {
  assert.deepEqual(derivedMark(pub, 'evidence', 'grant', 'organization'), {});
  assert.deepEqual(derivedMark(pre, 'evidence', 'grant', 'organization'), {
    'data-studio-field': 'evidence[grant].organization',
    'data-studio-derived': '',
  });
  assert.equal(
    renderToStaticMarkup(
      <Mark input={pre} at={['evidence', 'grant', 'organization']} derived>
        Acme Inc.
      </Mark>,
    ),
    '<span data-studio-mark="" data-studio-field="evidence[grant].organization" data-studio-derived="">Acme Inc.</span>',
  );
  assert.equal(
    renderToStaticMarkup(
      <Mark input={pub} at={['evidence', 'grant', 'organization']} derived>
        Acme Inc.
      </Mark>,
    ),
    'Acme Inc.',
  );
  assert.deepEqual(markProps('practice.thesis', null, { derived: true }), {
    'data-studio-field': 'practice.thesis',
    'data-studio-derived': '',
  });
  assert.deepEqual(controlMark(pub), {});
  assert.deepEqual(controlMark(pre), { 'data-studio-control': '' });
  assert.equal(COPY_ATTRIBUTE, 'data-studio-copy');
  assert.equal(DERIVED_ATTRIBUTE, 'data-studio-derived');
  assert.equal(CONTROL_ATTRIBUTE, 'data-studio-control');
});

test("the kit's Heading carries a field marker on its own element, as RichText does: in a preview render alone", () => {
  assert.equal(
    renderToStaticMarkup(
      <Heading level={3} className="t" field={fieldMark(pre, 'sections', 'about', 'title')}>
        About
      </Heading>,
    ),
    '<h3 class="t" data-studio-field="sections[about].title">About</h3>',
  );
  assert.equal(
    renderToStaticMarkup(
      <Heading level={3} className="t" field={fieldMark(pub, 'sections', 'about', 'title')}>
        About
      </Heading>,
    ),
    '<h3 class="t">About</h3>',
  );
});

test("the kit's LinkText carries a link's marks on its own element: in a preview render alone", () => {
  const link = { url: 'https://code.example.test/tide', label: 'Source', platform: 'github' };
  const ctx = (input: object) => ({ input }) as unknown as RenderContext;
  assert.equal(
    renderToStaticMarkup(
      <LinkText
        link={link}
        ctx={ctx(pre)}
        className="l"
        marks={{
          ...fieldMark(pre, 'works', 'tide', 'links', 0, 'label'),
          ...itemMark(pre, 'works', 'tide', 'links', 0),
        }}
      />,
    ),
    '<a class="l" href="https://code.example.test/tide" data-platform="github" data-studio-field="works[tide].links[0].label" data-studio-item="works[tide].links[0]">Source</a>',
  );
  assert.equal(
    renderToStaticMarkup(
      <LinkText
        link={link}
        ctx={ctx(pub)}
        className="l"
        marks={{
          ...fieldMark(pub, 'works', 'tide', 'links', 0, 'label'),
          ...itemMark(pub, 'works', 'tide', 'links', 0),
        }}
      />,
    ),
    '<a class="l" href="https://code.example.test/tide" data-platform="github">Source</a>',
  );
});
