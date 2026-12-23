import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Horizontal Cinema's stylesheet, read as rules: the phone's spacing, where a review measured
// it short (HOR-4, HOR-5).

/** Every rule of the stylesheet, comments gone. */
const CSS = readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

/** Each `@media <query> {` block's text, to its closing brace at column 0. */
const blocks = (query: string): string[] => {
  const found: string[] = [];
  for (let at = CSS.indexOf(`@media ${query} {`); at >= 0;) {
    const end = CSS.indexOf('\n}\n', at);
    found.push(CSS.slice(at, end));
    at = CSS.indexOf(`@media ${query} {`, end);
  }
  return found;
};

/** The declarations of every rule whose selector is exactly `selector`, in `within`, joined. */
const declared = (selector: string, within: string): string =>
  [...within.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, head]) => head!.trim().replace(/\s+/g, ' ') === selector)
    .map(([, , body]) => body)
    .join('');

const PHONE = '(max-width: 47.99rem)';
const at = (selector: string) => `[data-variant='horizontal-cinema'] ${selector}`;

/**
 * A selector's weight in the cascade, as [ids, classes, types], for the plain selectors it's asked
 * of: an attribute and a pseudo-class count as a class, and :not() as what it holds.
 */
const weight = (selector: string): [number, number, number] => {
  assert.doesNotMatch(selector, /::|:(?:is|has|where)\(/, `a plain selector: ${selector}`);
  // An attribute's value can hold anything, so each attribute is counted as a bare pair first.
  const bare = selector.replace(/\[[^\]]*\]/g, '[]');
  return [
    (bare.match(/#[\w-]+/g) ?? []).length,
    (bare.match(/\[\]|\.[\w-]+|:(?!not\()[\w-]+/g) ?? []).length,
    (bare.match(/(?:^|[\s>+~(])[a-z][\w-]*/gi) ?? []).length,
  ];
};

/** Every rule of the stylesheet that declares `property`, its selector one line, in source order. */
const declaring = (property: string) =>
  [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => body!.includes(`${property}:`))
    .map(([, head, body]) => ({ selector: head!.trim().replace(/\s+/g, ' '), body: body! }));

test('on a phone the title card’s tagline band keeps space under it, with no bottom bar to give it (HOR-4)', () => {
  const phone = blocks(PHONE).join('\n');
  assert.match(declared(at('.hc-shell .hc-bar--bottom'), phone), /display: none;/);
  assert.match(declared(at('.hc-card__subtitles'), phone), /padding-block-end: var\(--space-l\);/);
});

test('on a phone the full record’s rows have room around and between their lines, on the scenes’ inset (HOR-5)', () => {
  const phone = blocks(PHONE).join('\n');
  const row = declared(at('.hc-record__summary'), phone);
  assert.match(row, /padding-block: var\(--space-xs\);/);
  assert.match(row, /gap: var\(--space-3xs\) var\(--space-s\);/);
  assert.doesNotMatch(row, /padding-block: 0;|row-gap: 0;/);
  assert.match(
    declared(at('.hc-record'), phone),
    /padding-inline: calc\(var\(--layout-inset\) \+ var\(--layout-pad\)\);/,
  );
});

test('on a laptop’s short window the strip steps its spacing down and widens two-section scenes, never its type (HOR-1)', () => {
  const short = blocks(
    'screen and (min-width: 64rem) and (min-height: 44rem) and (max-height: 56rem) and (hover: hover) and (pointer: fine)',
  );
  assert.equal(short.length, 1);
  const block = short[0]!;
  // Only where the strip shows, below the 900 px window the strip was laid out for: a shell that
  // falls back top to bottom keeps the full top line and bars, so their controls' rings aren't cut.
  assert.equal(declared(at(".hc[data-view='strip']"), block), '');
  assert.match(
    declared(at(".hc[data-view='strip']:not(:has(.hc-shell[data-fit='over']))"), block),
    /--layout-pad-block: var\(--space-2xs\);/,
  );
  assert.match(block, /\[data-w='8'\]:has\(\.hc-section \+ \.hc-section\) \{\s*--layout-cols: 10;/);
  assert.match(block, /grid-column: span 5;/);
  // Spacing alone: no size, line height, or face changes, so every scene keeps its words as set.
  assert.doesNotMatch(block, /font-size|line-height|font-family|--type-/);
});

test('a scene that still overflows in a wider face opens a width wider, never shrinking its type', () => {
  const strip = blocks(
    'screen and (min-width: 64rem) and (min-height: 44rem) and (hover: hover) and (pointer: fine)',
  ).join('\n');
  const room = (scene: string) =>
    declared(
      at(`.hc[data-view='strip'] .hc-shell:not([data-fit='over']) .hc-scene[data-room]${scene}`),
      strip,
    );
  assert.match(room("[data-w='4']"), /--layout-cols: 6;/);
  assert.match(room("[data-w='6']"), /--layout-cols: 8;/);
  // Eight columns, or the laptop's ten for two sections, open to the full twelve, a half each.
  assert.ok(strip.includes(".hc-scene[data-room][data-w='8'],"));
  assert.match(
    strip,
    /\.hc-scene\[data-room\]\[data-kind='sections'\]\[data-w='8'\]:has\(\.hc-section \+ \.hc-section\) \{\s*--layout-cols: 12;/,
  );
  assert.match(
    strip,
    /\.hc-scene\[data-room\]\[data-kind='sections'\]\[data-w='8'\]\s*\.hc-pic\s*> :is\(\.hc-section \+ \.hc-section, \.hc-section:has\(\+ \.hc-section\)\) \{\s*grid-column: span 6;/,
  );
  // A full-width signature work gives its words a column of its still's.
  assert.match(
    room(' .hc-lead'),
    /'still still still still still still \. words words words words words'/,
  );
  // Room alone: no rule keyed to it sets a size, line height, or face.
  for (const [, head, body] of strip.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (head!.includes('[data-room]'))
      assert.doesNotMatch(body!, /font-size|line-height|font-family|--type-|zoom|scale/);
  }
});

test('top to bottom the stage rings its edges over its scenes while it has focus, and only there', () => {
  const ring = declared(at(".hc-shell[data-fit='over'] .hc-stage:focus-visible::after"), CSS);
  assert.match(ring, /content: '';/);
  assert.match(ring, /position: absolute;/);
  assert.match(ring, /z-index: 1;/);
  assert.match(ring, /inset: 0;/);
  assert.match(ring, /border: var\(--ui-focus-width\) solid var\(--color-focus\);/);
  assert.match(ring, /pointer-events: none;/);
  // The pinned strip draws none of its own: the rule names the stacked shell alone.
  assert.equal(declared(at('.hc-stage:focus-visible::after'), CSS), '');
});

test('while the page travels the pinned strip its stage keeps no snap of its own, and at rest it keeps the strip’s: the rule that turns it off outweighs the strip’s snap', () => {
  // The pin travels the strip with the page's own scroll and snaps it to a scene in script once the
  // page rests. A snap of the stage's own as well holds the strip still under the page, then jumps it
  // a scene, and the page is cut to it. The strip's rule names more than the pin's did, so it won and
  // the stage kept its snap. Both match the travelling stage, so the travel's has to weigh more, or as
  // much and come later.
  const rules = declaring('scroll-snap-type');
  const strip = rules.filter(({ body }) => /scroll-snap-type: x mandatory;/.test(body));
  const off = rules.filter(({ body }) => /scroll-snap-type: none;/.test(body));
  assert.equal(strip.length, 1, rules.map(({ selector }) => selector).join(' | '));
  assert.equal(off.length, 1, rules.map(({ selector }) => selector).join(' | '));
  const [mandatory, none] = [strip[0]!, off[0]!];
  const [a, b] = [weight(none.selector), weight(mandatory.selector)];
  const order = a.findIndex((n, index) => n !== b[index]);
  const outweighs =
    order >= 0 ? a[order]! > b[order]! : rules.indexOf(none) > rules.indexOf(mandatory);
  assert.ok(outweighs, `${none.selector} (${a}) under ${mandatory.selector} (${b})`);
  // Only while the page travels it, which the controller marks: at rest the snap lands a jump the
  // browser makes to something in a scene (find in page, a focus, a link) on its scene, at once.
  assert.match(none.selector, /\.hc-shell\[data-pin\]\[data-travel\]/);
  // And only with motion: with reduced motion the strip cuts from scene to scene, onto its snap.
  assert.match(
    declared(none.selector, blocks('(prefers-reduced-motion: no-preference)').join('\n')),
    /scroll-snap-type: none;/,
  );
});

test('a scene’s words arrive by moving alone, never dimmed, so a frame off screen keeps its contrast', () => {
  const arrive = CSS.slice(CSS.indexOf('@keyframes horizontal-cinema-arrive'));
  const body = arrive.slice(0, arrive.indexOf('\n}\n'));
  assert.match(body, /transform: translateX\(var\(--layout-arrive\)\);/);
  assert.doesNotMatch(body, /opacity|filter/);
});

test('a touch screen in the strip’s room shows the strip’s bar in flow and Strip | List, by size and pointer both (row 43)', () => {
  const ROOM = '(min-width: 64rem) and (min-height: 44rem)';
  const TOUCH = `screen and ${ROOM} and (not ((hover: hover) and (pointer: fine)))`;
  const BAR = at(".hc[data-view='strip'] .hc-shell:not([data-fit='over']) .hc-scrub");
  const touch = blocks(TOUCH);
  assert.equal(touch.length, 1);
  const bar = declared(BAR, touch[0]!);
  for (const rule of [/display: flex;/, /flex-wrap: wrap;/]) assert.match(bar, rule);
  // In flow: the bar lies at the end of the scenes, so nothing it covers, on screen or on paper.
  assert.doesNotMatch(bar, /position:|inset-|z-index:/);
  assert.match(
    declared(at(".hc[data-view='strip'] .hc-chrome__views"), touch[0]!),
    /display: inline-flex;/,
  );
  // A screen's only: on paper the print rule's plain rail stands, by touch as by mouse (RC1 6(a)).
  assert.equal(blocks(TOUCH.replace('screen and ', '')).length, 0);
  assert.match(declared(at('.hc-scrub'), blocks('print').join('\n')), /display: block;/);
  // Nothing else shows the bar or sticks it, so a phone, a short landscape window, the mouse strip,
  // and the fallback a face too wide sends top to bottom keep what they had.
  assert.doesNotMatch(CSS, /\.hc-scrub \{[^}]*position: sticky/);
  assert.equal(
    [...CSS.matchAll(/@media ([^{]+) \{/g)].filter(
      ([, query]) =>
        /not \(\(hover: hover\) and \(pointer: fine\)\)/.test(query!) && !query!.includes(ROOM),
    ).length,
    0,
  );
});

test('on paper the skip link stays in the page, off it by its own move as on screen, never removed', () => {
  const print = blocks('print').join('\n');
  assert.doesNotMatch(print, /\.hc-skip[,\s{]/);
  assert.match(
    declared(at('.hc-skip'), CSS),
    /position: absolute;[\s\S]*transform: translateY\(-200%\);/,
  );
});

test('the title card’s name rises into place at full strength, never from transparent, with or without a script', () => {
  const rise = CSS.slice(CSS.indexOf('@keyframes horizontal-cinema-rise'));
  const body = rise.slice(0, rise.indexOf('\n}\n'));
  assert.match(body, /transform: translateY\(0\.12em\);/);
  assert.doesNotMatch(body, /opacity|filter/);
  assert.match(CSS, /\.hc-card__name \{\n\s+animation: horizontal-cinema-rise /);
});

test('on the matte’s bands a focus ring is the band’s ink, through the focus color the platform’s ring reads', () => {
  // The platform draws every ring from --color-focus in a later layer than this stylesheet, so a
  // band sets the color it inherits, and no outline color of its own, which would lose to it.
  // The top line's own links take it from their own rule, below: the band itself keeps the page's.
  for (const band of ['.hc-bar', '.hc-scene[data-matte]'])
    assert.match(declared(at(band), CSS), /--color-focus: var\(--color-on-scrim\);/, band);
  assert.doesNotMatch(CSS, /outline-color/);
});

test('the end credits are a band of the matte, so their rings are the band’s ink too, under more contrast as at rest (row 46)', () => {
  // The roll's ground is the matte and its links the matte's ink, as on a bar; the page's focus
  // color is the canvas's, and under prefers-contrast: more it's the text color, dark on the matte.
  const credits = declared(at('.hc-credits'), CSS);
  assert.match(credits, /background-color: var\(--layout-matte\);/);
  assert.match(declared(at('.hc-credits a'), CSS), /color: var\(--color-on-scrim\);/);
  assert.match(credits, /--color-focus: var\(--color-on-scrim\);/);
});

test('a ring is shaped through the focus tokens alone: no outline of its own, and the stage and a scene ring inside their edges', () => {
  // An outline here loses to the platform's ring, a later layer, so the stylesheet sets none.
  assert.doesNotMatch(CSS, /(^|[\s;{])outline(-[a-z]+)?\s*:/m);
  for (const part of ['.hc-stage:focus-visible', '.hc-scene:focus-visible'])
    assert.match(
      declared(at(part), CSS),
      /--ui-focus-offset: calc\(var\(--ui-focus-width\) \* -1\);/,
      part,
    );
  for (const part of [
    '.hc-minimap__chapter a:focus-visible',
    '.hc-board__map a:focus-visible',
    '.hc-record__item:focus-within > .hc-record__summary:focus-visible',
  ])
    assert.match(declared(at(part), CSS), /--ui-focus-offset: var\(--space-3xs\);/, part);
});

test('on a phone a scene fold’s summary rings inside its own edges: the scene clips, and the summary runs its width (row 111)', () => {
  // A fold's summary is a bar across its scene, which clips (overflow: clip), so a ring set out
  // from the summary loses its sides; inset, through the platform's offset token, it keeps them.
  assert.match(
    declared(at('.hc-fold__summary:focus-visible'), blocks(PHONE).join('\n')),
    /--ui-focus-offset: calc\(var\(--ui-focus-width\) \* -1\);/,
  );
});

test('on a phone a closed fold’s summary rounds its bottom corners to its scene’s, so its inset ring keeps them (row 111)', () => {
  // On a phone the bottom bar is hidden, so a closed fold's summary is its scene's last row, and the
  // scene rounds and clips its corners: square, the summary's inset ring lost its bottom corners there.
  const phone = blocks(PHONE).join('\n');
  assert.match(declared(at('.hc-shell .hc-bar--bottom'), phone), /display: none;/);
  const closed = declared(at('.hc-shell .hc-fold:not([open]) > .hc-fold__summary'), phone);
  // The scene's own radius: the card's, since a scene is a frame for words and controls.
  const scene = /border-radius: (var\(--ui-radius-[a-z]+\));/.exec(declared(at('.hc-scene'), CSS));
  assert.ok(scene, 'the scene sets its radius');
  assert.equal(scene[1], 'var(--ui-radius-card)');
  assert.ok(closed.includes(`border-end-start-radius: ${scene[1]};`), closed);
  assert.ok(closed.includes(`border-end-end-radius: ${scene[1]};`), closed);
});

test('on the title card a focus ring is the canvas’s ink, text-primary: the card’s panel is the canvas, not the matte', () => {
  // The matte scene's rule gives its rings the band's ink, on-scrim; the card inside it is drawn on
  // the canvas, so it sets the focus color its rings read there, and still no outline of its own.
  assert.match(
    declared(at('.hc-scene[data-matte] .hc-card'), CSS),
    /--color-focus: var\(--color-text-primary\);/,
  );
  assert.doesNotMatch(CSS, /(^|[\s;{])outline(-[a-z]+)?\s*:/m);
});

test('a bar’s Next rings inside its bar: an inset ring, and the box grown by the ring’s width each side so it clears the text', () => {
  // The bar is barely taller than the link's line, so a ring offset outward overhangs it onto the
  // scene's canvas, in the band's light ink. Inset, the ring keeps to the box; the padding gives it
  // the ring's width clear of the text, and the margin takes that back, so the text stays put.
  assert.match(
    declared(at('.hc-bar__next:focus-visible'), CSS),
    /--ui-focus-offset: calc\(var\(--ui-focus-width\) \* -1\);/,
  );
  const next = declared(at('.hc-bar__next'), CSS);
  assert.match(next, /padding-inline: var\(--ui-focus-width\);/);
  assert.match(next, /margin-inline: calc\(var\(--ui-focus-width\) \* -1\);/);
});

test('no other link in a bar sets its ring’s offset: the inset is the Next link’s alone, the one with the padding to clear its text', () => {
  const next = at('.hc-bar__next:focus-visible');
  const others = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, head, body]) => ({ head: head!.trim().replace(/\s+/g, ' '), body: body! }))
    .filter(({ head, body }) => head.includes('.hc-bar') && body.includes('--ui-focus-offset'))
    .map(({ head }) => head)
    .filter((head) => head !== next);
  assert.deepEqual(others, []);
});

test('a scene’s one column is its own width, and the bottom bar wraps and breaks its words, never cutting them short, so its credit or note and Next link keep inside the scene', () => {
  // Sized by what its rows hold, the column ran past the scene's clipped edge under a bar set wider
  // than its scene, and the bars' ends, the Next link's ring with them, were cut off. Cut short to
  // fit, under an ellipsis, the bar's words were lost at 200% root text: they wrap instead.
  assert.match(declared(at('.hc-scene'), CSS), /grid-template-columns: minmax\(0, 1fr\);/);
  const bottom = declared(at('.hc-bar--bottom'), CSS);
  assert.match(bottom, /flex-wrap: wrap;/);
  assert.match(bottom, /overflow-wrap: anywhere;/);
  assert.doesNotMatch(declared(at('.hc-bar__next'), CSS), /flex:|text-overflow|white-space/);
});

/** The top line's own links, its name and its site nav, and the visitor's control: never the band as a whole. */
const TOP_LINE_LINKS =
  ':is(.hc-chrome__name, .hc-chrome__nav, .hc-chrome > [data-visitor-control-slot])';

test('on the top line its own links and the visitor’s control ring in the band’s ink, and the Appearance summary rings inside its own box', () => {
  // The band as a whole never sets it: a region inside it with a ground of its own keeps its pair.
  assert.doesNotMatch(declared(at('.hc-chrome'), CSS), /--color-focus/);
  assert.match(declared(at(TOP_LINE_LINKS), CSS), /--color-focus: var\(--color-on-scrim\);/);
  // Offset outward the summary's ring ran off the band, where the band's ink didn't hold (#213's
  // cluster D) and a 2px ring counted 282 of its 384 pixels in every row; inside its box it lies on
  // the band. The platform's outline draws it, at the offset it reads, in every row, forced colors too.
  const summary = declared(at('.hc-chrome summary:focus-visible'), CSS);
  assert.match(summary, /--ui-focus-offset: calc\(var\(--ui-focus-width\) \* -1\);/);
  assert.doesNotMatch(summary, /outline|box-shadow/);
  // Twice the ring's width clear of the text on either side, taken back by the margin, as the bar's
  // Next link has it: the text stays where it was, and the ring inside the box cuts neither the text
  // nor the chevron's tip, which a quarter turn sets past its box.
  const room = declared(at('.hc-chrome summary'), CSS);
  assert.match(room, /padding-inline: calc\(var\(--ui-focus-width\) \* 2\);/);
  assert.match(room, /margin-inline: calc\(var\(--ui-focus-width\) \* -2\);/);
  // On the strip the band is one line of the module's height, and a language's control could stand
  // taller than it; there the band takes the control's height, on the full strip and the short one,
  // so the summary's box, and the ring inside it, lie on the band. The control keeps the language's
  // height: a composition reads the platform's token and never sets it.
  const strip = blocks(
    'screen and (min-width: 64rem) and (min-height: 44rem) and (hover: hover) and (pointer: fine)',
  ).join('\n');
  const short = blocks(
    'screen and (min-width: 64rem) and (min-height: 44rem) and (max-height: 56rem) and (hover: hover) and (pointer: fine)',
  ).join('\n');
  assert.match(
    declared(at(".hc[data-view='strip']"), strip),
    /--layout-chrome: max\(calc\(var\(--space-s\) \* 2\.4\), var\(--ui-control-height, 0px\)\);/,
  );
  assert.match(
    declared(at(".hc[data-view='strip']:not(:has(.hc-shell[data-fit='over']))"), short),
    /--layout-chrome: max\(calc\(var\(--space-s\) \* 2\), var\(--ui-control-height, 0px\)\);/,
  );
  assert.doesNotMatch(CSS, /--ui-control-height:/);
});

const STRIP =
  'screen and (min-width: 64rem) and (min-height: 44rem) and (hover: hover) and (pointer: fine)';

test('on the strip the open Appearance panel drops from the band’s foot on its own surface, held to the window under the band, in the canvas’s ink', () => {
  // Centred on the band the panel grew about it and ran above the window: its selects were out of
  // reach, and its radios lay over the scene in the band's ink.
  const strip = blocks(STRIP).join('\n');
  const panel = declared(
    at(
      ".hc[data-view='strip'] .hc-chrome [data-ui-slot='disclosure'][open] > [data-ui-slot='disclosure.content']",
    ),
    strip,
  );
  // Only while it's open: closed, its content stays folded away in the band's flow. Placed off the
  // band while closed, its rows were laid out over the pinned strip, where the contrast check read a
  // closed label as text the strip's frame covers.
  assert.equal(
    declared(at(".hc[data-view='strip'] .hc-chrome [data-ui-slot='disclosure.content']"), strip),
    '',
  );
  assert.match(panel, /position: absolute;/);
  assert.match(panel, /inset-block: 100% auto;/);
  assert.match(panel, /max-block-size: calc\(100dvh - 100%\);/);
  assert.match(panel, /overflow: auto;/);
  assert.match(panel, /background-color: var\(--color-surface-default\);/);
  assert.match(panel, /--color-focus: var\(--color-text-primary\);/);
  // Off the strip, a phone's band grows to hold the open control, in its flow.
  assert.doesNotMatch(declared(at("[data-ui-slot='disclosure.content']"), CSS), /position/);
});

test('every top-line link row 90 cleared takes the band’s ink from the name and nav rule: the name, Strip, List and Get in touch', () => {
  assert.match(declared(at(TOP_LINE_LINKS), CSS), /--color-focus: var\(--color-on-scrim\);/);
  const index = readFileSync(new URL('./index.tsx', import.meta.url), 'utf8');
  const header = index.slice(
    index.indexOf('<header className="hc-chrome">'),
    index.indexOf('</header>'),
  );
  const nav = header.slice(
    header.indexOf('<nav className="hc-chrome__nav"'),
    header.indexOf('</nav>') + '</nav>'.length,
  );
  assert.match(header, /<a className="hc-chrome__name"/);
  assert.match(nav, /<span className="hc-chrome__views"/);
  assert.match(nav, />Strip</);
  assert.match(nav, />List</);
  assert.match(nav, /<a className="hc-chrome__contact"/);
  // Every link the top line draws is its name or one in the nav: the visitor's control is a slot.
  const links = (text: string) => (text.match(/<a\b/g) ?? []).length;
  assert.equal(links(header), 1 + links(nav));
});

test('on paper the rail prints as a plain list of its chapters and Strip | List as a plain line, and the scrubber’s buttons stay hidden', () => {
  // RC1 6(a): print keeps the rail and the views, in the print palette, nothing interactive. The rail's
  // chapter links are internal, so they print as their words (a URL follows only an external link).
  const print = blocks('print').join('\n');
  for (const rail of [
    '.hc-scrub',
    ".hc[data-view='strip'] .hc-shell:not([data-fit='over']) .hc-scrub",
  ])
    assert.match(declared(at(rail), print), /display: block;/, rail);
  for (const gone of [
    '.hc-scrub__transport',
    '.hc-scrub__status',
    '.hc-minimap__blocks',
    '.hc-minimap__window',
    '.hc-minimap__contents',
  ])
    assert.match(declared(at(gone), print), /display: none;/, gone);
  assert.match(declared(at('.hc-minimap ol'), print), /display: block;[\s\S]*list-style: decimal;/);
  assert.match(declared(at('.hc-minimap__chapter'), print), /display: list-item;/);
  assert.match(
    declared(at('.hc-minimap__chapter a'), print),
    /color: var\(--color-text-primary\);/,
  );
  assert.match(declared(at('.hc-chrome__views'), print), /display: inline-flex;/);
  assert.match(
    declared(at('.hc-chrome__views a[aria-current]'), print),
    /background-color: transparent;/,
  );
  assert.doesNotMatch(print, /\.hc-scrub,/);
});

test('the strip is a screen’s: on paper, landscape included, the scenes run top to bottom, so none is cut at the page’s side', () => {
  const strip = [...CSS.matchAll(/@media ([^{]+) \{/g)]
    .map(([, query]) => query!)
    .filter(
      (query) =>
        query.includes('(min-width: 64rem) and (min-height: 44rem)') &&
        query.includes('(hover: hover) and (pointer: fine)') &&
        !query.includes('not ('),
    );
  assert.equal(strip.length, 5, strip.join(' | '));
  for (const query of strip) assert.match(query, /^screen and /, query);
  // A shell the controller pinned on screen keeps no strip's length on paper.
  assert.match(
    declared(at('.hc-shell[data-pin]'), blocks('print').join('\n')),
    /block-size: auto;/,
  );
});

test('top to bottom the chapter control’s bar holds its button’s focus ring, with a ring’s room above and below it', () => {
  const root = declared("[data-variant='horizontal-cinema']", CSS);
  assert.match(
    root,
    /--layout-ring-room: calc\(2 \* var\(--ui-focus-width\) \+ max\(0px, var\(--ui-focus-offset\)\)\);/,
  );
  assert.match(root, /--layout-jump: calc\(2\.75rem \+ 2 \* var\(--layout-ring-room\) \+ 1px\);/);
  // The token's 2.75rem is the button's least height, and the bar holds the button inside its room.
  assert.match(declared(at('.hc-jump__button'), CSS), /min-block-size: 2\.75rem;/);
  const bar = declared(at('.hc-jump'), CSS);
  assert.match(bar, /min-block-size: var\(--layout-jump\);/);
  assert.match(bar, /padding-block: var\(--layout-ring-room\);/);
  assert.match(bar, /border-block-end: 1px solid /);
  // What sits under the bar starts below it: the sheet, and whatever a link lands on.
  assert.match(declared(at('.hc-jump__sheet'), CSS), /inset-block: var\(--layout-jump\) auto;/);
  assert.match(
    declared(at('.hc-shell :is(.hc-scene, [id])'), CSS),
    /scroll-margin-block-start: calc\(var\(--layout-jump\) \+ var\(--space-2xs\)\);/,
  );
});
