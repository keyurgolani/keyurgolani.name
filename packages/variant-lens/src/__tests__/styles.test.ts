import assert from 'node:assert/strict';
import test from 'node:test';
import { LENSES } from '../lens';
import { MANIFEST, STYLES } from './harness';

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

test('a choice moves nothing: a lit card takes no room of its own, and its reason stands on the rim', () => {
  for (const rule of RULES.filter(({ selector }) => selector.includes(':checked'))) {
    if (!/\.lens-(?:rec|band)(?![\w-])[^,]*$/m.test(rule.selector)) continue;
    assert.doesNotMatch(
      rule.body,
      /(?:^|[;\s])(?:margin|padding|border(?:-width)?|inline-size|block-size|font-size|order|grid|position)[\w-]*:(?! solid)/,
      rule.selector,
    );
  }
  const why = RULES.find(({ selector }) => selector === "[data-variant='lens'] .lens-rec__why")!;
  assert.equal(valueOf(why, 'position'), 'absolute');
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
      /:checked|\.lens-lit/.test(selector) && /surface-lit|outline: 1px/.test(body),
  );
  assert.ok(lights.length > 1);
  for (const { at, selector } of lights) assert.ok(at.includes('@media not print'), selector);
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
