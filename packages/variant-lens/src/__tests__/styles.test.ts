import assert from 'node:assert/strict';
import test from 'node:test';
import { bandFits, LENSES } from '../lens';
import { MANIFEST, SOURCES, STYLES } from './harness.test';

// What the stylesheet promises: a choice works with no script, moves nothing
// and stays off paper, and motion only where the reader allows it.

interface Rule {
  readonly at: readonly string[];
  readonly selector: string;
  readonly body: string;
}

/** Each style rule with the at-rules around it, comments left out; a rule inside another is part of its body. */
const RULES: readonly Rule[] = (() => {
  const text = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const at: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '}') {
      at.pop();
      start = index + 1;
    } else if (text[index] === '{') {
      const prelude = text.slice(start, index).trim().replace(/\s+/g, ' ');
      start = index + 1;
      if (prelude.startsWith('@')) {
        at.push(prelude);
        continue;
      }
      let depth = 1;
      while (depth > 0) {
        index += 1;
        depth += text[index] === '{' ? 1 : text[index] === '}' ? -1 : 0;
      }
      rules.push({ at: [...at], selector: prelude, body: text.slice(start, index) });
      start = index + 1;
    }
  }
  return rules;
})();

/** The value a rule gives a property. */
const valueOf = ({ body }: Rule, property: string) =>
  new RegExp(`(?:^|[;{\\s])${property}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

const chosen = (id: string) => `:has(.lens-reason__input[value='${id}']:checked)`;
const keeps = (id: string) => `:has( .lens-keep__input[value='${id}']:checked )`;
const flat = (text: string) => text.replace(/\s+/g, '');
/** The rules with a selector that needs every one of `parts`. */
const rulesFor = (...parts: readonly string[]) =>
  RULES.filter(({ selector }) =>
    selector
      .split(/,(?![^(]*\))/)
      .some((each) => parts.every((part) => flat(each).includes(flat(part)))),
  );

test("each reason alone lights its cards, says why and shows its line, by the form's own state", () => {
  for (const { id } of LENSES) {
    const lit = rulesFor(chosen(id), `.lens-rec[data-fit~='${id}']`);
    assert.ok(
      lit.some((rule) => valueOf(rule, 'background')),
      `${id} lights`,
    );
    const shows = (part: string, property: string, ...also: string[]) =>
      rulesFor(chosen(id), `${part}[data-for='${id}']`, ...also).some((rule) =>
        ['flex', 'block', 'visible'].includes(valueOf(rule, property) ?? ''),
      );
    assert.ok(shows('.lens-rec__why', 'display'), `${id} says why`);
    assert.ok(shows('.lens-open__line', 'visibility'), `${id} says where to start`);
    assert.ok(shows('.lens-close__line', 'display', keeps(id)), `${id}, kept, ends the page`);
  }
  // The question gives its place to the stage line, and nothing waits for a script's mark.
  assert.ok(
    rulesFor('.lens-ask:has(.lens-reason__input:checked)', '.lens-ask__question').length > 0,
  );
  assert.doesNotMatch(STYLES, /scripting|data-enhanc|\.js\b/);
});

/** What a rule sets. */
const setBy = ({ body }: Rule) =>
  [...body.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:/g)].map(([, name]) => name!);
/** `text` cut at each `mark` that stands outside every bracket. */
function cutAt(text: string, mark: RegExp): string[] {
  const parts = [''];
  let depth = 0;
  for (const letter of text) {
    if ('(['.includes(letter)) depth += 1;
    if (')]'.includes(letter)) depth -= 1;
    if (depth === 0 && mark.test(letter)) parts.push('');
    else parts[parts.length - 1] += letter;
  }
  return parts;
}

/** The rules of a choice whose own subject is a card, or a band. */
const touching = (part: 'rec' | 'band') =>
  RULES.filter(({ selector }) =>
    cutAt(selector, /,/).some(
      (each) =>
        each.includes(':checked') &&
        new RegExp(`\\.lens-${part}(?![\\w-])`).test(cutAt(each.trim(), /\s/).at(-1)!),
    ),
  );

test('a choice moves nothing: it colours a card and rims it, thickens a rule over a band, and no more', () => {
  const card = touching('rec');
  const band = touching('band');
  assert.ok(card.length >= 4 && band.length >= 3);
  for (const rule of card)
    for (const name of setBy(rule))
      assert.match(name, /^(?:background|outline(?:-offset|-width)?|animation)$/, rule.selector);
  // The rule stands clear of the band, so only its own weight and whether it's there may change.
  for (const rule of band)
    for (const name of setBy(rule))
      assert.match(name, /^(?:display|border-block-start-width|animation)$/, rule.selector);
  for (const part of ['.lens-rec__why', '.lens-band[data-fit]::before']) {
    const own = RULES.find(({ selector }) => selector === `[data-variant='lens'] ${part}`)!;
    assert.equal(valueOf(own, 'position'), 'absolute', part);
  }
});

/** A layout property's value in the root rule, under forced colours or not. */
const root = (property: string, forced = false) =>
  RULES.flatMap((rule) =>
    rule.selector === "[data-variant='lens']" &&
    rule.at.some((each) => each.includes('forced-colors: active')) === forced
      ? (valueOf(rule, property) ?? [])
      : [],
  )[0];

test('a kept path doubles its rims and its rules, and in forced colours each is heavier still', () => {
  for (const { id } of LENSES) {
    const kept = rulesFor(chosen(id), keeps(id), `.lens-rec[data-fit~='${id}']`);
    assert.ok(
      kept.some((rule) => valueOf(rule, 'outline-width') === 'var(--layout-rim-kept-size)'),
      id,
    );
  }
  const rules = rulesFor(':checked', '.lens-band', '::before').filter((rule) =>
    valueOf(rule, 'border-block-start-width'),
  );
  assert.ok(rules.length > 0);
  for (const rule of rules)
    assert.equal(valueOf(rule, 'border-block-start-width'), 'var(--layout-rim-kept-size)');
  const sizes = [false, true].flatMap((forced) =>
    ['--layout-rim-size', '--layout-rim-kept-size'].map((name) =>
      parseInt(root(name, forced)!, 10),
    ),
  );
  assert.equal(sizes[1], 2 * sizes[0]!);
  assert.ok(sizes[0]! < sizes[2]! && sizes[2]! < sizes[3]!, sizes.join(' '));
});

test("in forced colours what is chosen is set in the page's own pair, turned over, with no plate behind its words", () => {
  // The platform gives the accent and its ink one system colour there, so the pair has to change.
  assert.equal(root('--layout-chosen-ground', true), 'var(--color-text-primary)');
  assert.equal(root('--layout-chosen-ink', true), 'var(--color-canvas)');
  const bare = RULES.filter((rule) => valueOf(rule, 'forced-color-adjust') === 'none')
    .map(({ selector }) => selector)
    .join(', ');
  for (const part of [
    ':is(.lens-reason, .lens-keep):has(:checked)',
    ...LENSES.map(({ id }) => `.lens-rec__why[data-for='${id}']`),
  ])
    assert.ok(bare.includes(part), part);
  const set = RULES.filter((rule) => valueOf(rule, 'background') === 'var(--layout-chosen-ground)');
  assert.equal(set.length, 3, "the reason, Keep, and a kept card's reason");
  for (const rule of set) assert.equal(valueOf(rule, 'color'), 'var(--layout-chosen-ink)');
});

test("a touch screen gives every control and every way on of the page's own 44 px", () => {
  const coarse = RULES.filter(({ at }) => at.includes('@media (pointer: coarse)'));
  const own = coarse.filter((rule) => valueOf(rule, 'min-block-size') === '44px');
  const over = coarse.filter(
    (rule) => valueOf(rule, 'inset-block') === 'min(0px, (100% - 44px) / 2)',
  );
  const covered = [...own, ...over].map(({ selector }) => selector).join(', ');
  for (const part of [
    '.lens-home',
    '.lens-menu',
    '.lens-index__head',
    '.lens-index__links a',
    '.lens-stage__go',
    '.lens-keep',
    '.lens-clear',
    '.lens-hero__actions a',
    '.lens-lead__on a',
    '.lens-open__line a',
    '.lens-close__line a',
    '.lens-next__title a',
    '.lens-closing .pf-action--quiet',
    '.lens-closing .pf-links a',
  ])
    assert.ok(covered.includes(part), part);
  // The rest are that tall for everybody.
  const reason = RULES.find(({ selector }) => selector === "[data-variant='lens'] .lens-reason")!;
  assert.match(valueOf(reason, 'min-block-size')!, /^calc\(46px/);
});

test('no rule is for a part or a reason the page never has', () => {
  const written = SOURCES.join('\n');
  for (const [, name] of STYLES.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(
    /\.((?:lens|pf)-[\w-]+)/g,
  )) {
    // A line's class is made from its block's, a form of the index from its name, and two parts are the kit's.
    const made = name!
      .replace(/^lens-(?:open|close)(?=__line$)/, '')
      .replace(/(?<=groups--)\w+$/, '');
    assert.ok(written.includes(made) || /^pf-(?:period|rich-text)$/.test(name!), name);
  }
  const lit = new Set(
    (['thesis', 'skills', 'tools', 'services'] as const).flatMap((part) =>
      bandFits({ id: 'practice', kind: 'practice', part }),
    ),
  );
  for (const { selector } of RULES)
    for (const [, id] of selector.matchAll(/\.lens-band\[data-fit~='(\w+)'\]/g))
      assert.ok(lit.has(id as never), selector);
  assert.doesNotMatch(STYLES, /:is\(\.lens-rec, \.lens-band\)\[data-fit~='read'\]|data-pinned/);
});

test('everything moves only where the reader and the page allow it', () => {
  const animated = RULES.filter((rule) => valueOf(rule, 'animation'));
  assert.ok(animated.length > 0);
  for (const { at, selector } of animated) {
    assert.ok(at.includes('@media (prefers-reduced-motion: no-preference)'), selector);
    for (const each of selector.split(/,(?=\s*\[data-variant='lens'\])/))
      assert.match(each, /:not\(\[data-motion='reduced'\], \[data-motion='static'\]\)/);
  }
  // It plays once, on the page's own timing.
  assert.match(STYLES, /animation: lens-rise var\(--motion-scene\) var\(--motion-curve\) both;/);
  assert.doesNotMatch(STYLES, /infinite/);
  // A card's colours cross-fade on the design language's timing, which a static page zeroes.
  for (const rule of RULES) {
    const duration = valueOf(rule, 'transition-duration');
    if (duration) assert.match(duration, /^var\(--ui-motion-(?:fast|standard)\)$/, rule.selector);
    assert.equal(valueOf(rule, 'transition'), undefined, rule.selector);
  }
});

test('paper has no question on it, and nothing on it is lit', () => {
  const hidden = RULES.filter(
    (rule) => rule.at.includes('@media print') && valueOf(rule, 'display') === 'none',
  ).map(({ selector }) => selector);
  for (const part of ['.lens-ask', '.lens-open', '.lens-menu'])
    assert.ok(
      hidden.some((selector) => selector.includes(part)),
      part,
    );
  const lights = RULES.filter(
    ({ selector, body }) =>
      /:checked|\.lens-lit/.test(selector) && /surface-lit|outline: var/.test(body),
  );
  assert.ok(lights.length > 1);
  for (const { at, selector } of lights) assert.ok(at.includes('@media not print'), selector);
});

test("paper keeps what a wide window shows: the opening's card, and what each lit card says on its rim", () => {
  const paper = RULES.filter(({ at }) => at.includes('@media print'));
  for (const part of ['.lens-hero > .lens-lead', '.lens-lit > .lens-rec__why']) {
    const shown = paper.filter(({ selector }) => selector.includes(part));
    const display = shown.map((rule) => valueOf(rule, 'display')).filter(Boolean);
    assert.deepEqual(new Set(display.map((value) => value !== 'none')), new Set([true]), part);
  }
  // The owner's own way to that work is on the card, so not under the headline too.
  assert.ok(
    paper.some(
      (rule) => rule.selector.includes('.lens-hero__told') && valueOf(rule, 'display') === 'none',
    ),
  );
});

test("each radio and each Keep draws its button's rim itself, so the focus ring stands off the rim", () => {
  const drawn = RULES.filter((rule) => valueOf(rule, 'border') === 'var(--ui-border-control)');
  for (const part of ['.lens-reason', '.lens-keep']) {
    assert.ok(
      drawn.some(({ selector }) => selector.includes(`${part}__input`)),
      part,
    );
    assert.ok(
      drawn.every(({ selector }) => !new RegExp(`\\${part}(?![\\w-])`).test(selector)),
      `${part} has no rim of its own`,
    );
  }
});

test("the bar's controls count as in view while it's docked: their scroll margin is the room the manifest reserves", () => {
  const reserve = MANIFEST.scrollReserve?.blockStart;
  const bar = RULES.find(({ selector }) => selector === "[data-variant='lens'] .lens-ask")!;
  assert.equal(valueOf(bar, 'position'), 'sticky');
  const controls = RULES.find(({ selector }) =>
    selector.endsWith('.lens-ask :is(input, a, button)'),
  );
  assert.equal(controls && valueOf(controls, 'scroll-margin-block'), `-${reserve} ${reserve}`);
});
