import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { BOXES_PER_SECOND } from './protocol';
import { nextPiece, startEditMode, targetOf, textNodeFor } from './frame-edit';
import { el, FakeDocument, type FakeElement } from './test-support/fake-dom';

// The frame's edit mode (Studio v1.1, §5.4.2), against a stand-in window and document: what a
// marked piece is, how the roving keys move between pieces, and what a click, a key, a focus, a
// hover and a tracked piece send Studio. frame-channel.test.ts runs it through the channel.

type Listener = (event: unknown) => void;

type Sent = { type: string; payload: Record<string, unknown> };
/** What the frame sent last. */
const last = (sent: readonly Sent[]): Sent =>
  sent[sent.length - 1] ?? { type: 'none', payload: {} };

/** A window: listeners in order with their capture flag, a document, a clock and hover. */
class FakeWindow {
  readonly listeners: Array<{ type: string; listener: Listener; capture: boolean }> = [];
  clock = 0;
  readonly performance = { now: () => this.clock };
  hover = true;
  readonly observed: FakeElement[] = [];
  constructor(readonly document: FakeDocument) {
    document.onFocus = (target) => this.fire('focusin', { target });
  }
  addEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === 'boolean' ? options : (options?.capture ?? false);
    this.listeners.push({ type, listener, capture });
  }
  removeEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === 'boolean' ? options : (options?.capture ?? false);
    const at = this.listeners.findIndex(
      (entry) => entry.type === type && entry.listener === listener && entry.capture === capture,
    );
    if (at !== -1) this.listeners.splice(at, 1);
  }
  fire(type: string, event: object) {
    for (const { listener } of this.listeners.filter((entry) => entry.type === type)) {
      listener(event);
    }
  }
  matchMedia(query: string) {
    assert.equal(query, '(hover: hover)');
    return { matches: this.hover };
  }
}

/** A page: a section with a name, a tagline, a link list, a bare link, and a work with a highlight. */
function page() {
  const name = el('h1', { 'data-studio-field': 'identity.name' }, 'Rowan Ito');
  const tagline = el(
    'p',
    { 'data-studio-field': 'identity.tagline' },
    'Maps ',
    el('b', {}, 'and'),
    ' tides',
  );
  const label = el(
    'a',
    { href: '/x', 'data-studio-field': 'links[0].label', tabindex: '3' },
    'Mail',
  );
  const link = el('li', { 'data-studio-item': 'links[0]' }, label, el('span', {}, ' (work)'));
  const bare = el('a', { href: '/about' }, 'About');
  const space = el('div', {}, 'decoration');
  const highlight = el('span', { 'data-studio-field': 'works[atlas].highlights[1]' }, 'Shipped');
  const work = el('article', { 'data-studio-item': 'works[atlas]' }, el('li', {}, highlight));
  const section = el(
    'section',
    { 'data-section-id': 'about' },
    name,
    tagline,
    link,
    bare,
    space,
    work,
  );
  const outside = el('footer', {}, el('a', { href: '/elsewhere' }, 'Elsewhere'));
  const root = el('main', {}, section, outside);
  const document = new FakeDocument(root);
  return { document, name, tagline, label, link, bare, space, highlight, work, section, outside };
}

function setup(t: { after: (run: () => void) => void }) {
  const dom = page();
  const win = new FakeWindow(dom.document);
  const sent: Sent[] = [];
  const send = (type: string, payload: unknown): boolean => {
    sent.push({ type, payload: payload as Record<string, unknown> });
    return true;
  };
  const mode = startEditMode(win as unknown as Window, send as never, {
    isLink: (event) => Boolean((event.target as unknown as FakeElement).closest('a[href]')),
  });
  t.after(() => mode.stop());
  const click = (target: FakeElement, init: Record<string, unknown> = {}) => {
    const event = {
      type: 'click',
      button: 0,
      target,
      composedPath: () => [target],
      defaultPrevented: false,
      stopped: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      stopPropagation() {
        event.stopped = true;
      },
      ...init,
    };
    win.fire('click', event);
    return event;
  };
  const key = (key: string) => {
    const event = {
      key,
      target: dom.document.activeElement,
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
    };
    win.fire('keydown', event);
    return event;
  };
  return { ...dom, win, sent, mode, click, key };
}

test('targetOf: the nearest field marker, its nearest item marker, and its section, each read as an address', () => {
  const dom = page();
  assert.deepEqual(targetOf(dom.label as unknown as Element), {
    field: 'links[0].label',
    item: 'links[0]',
    section: 'about',
  });
  // Inside a field, the item is the field's own nearest: a line's owner, here its work.
  assert.deepEqual(targetOf(dom.highlight as unknown as Element), {
    field: 'works[atlas].highlights[1]',
    item: 'works[atlas]',
    section: 'about',
  });
  assert.deepEqual(targetOf(dom.tagline.children[0] as unknown as Element), {
    field: 'identity.tagline',
    section: 'about',
  });
  assert.deepEqual(targetOf(dom.space as unknown as Element), { section: 'about' });
  assert.equal(targetOf(dom.outside as unknown as Element), null);
  // A marker whose address doesn't read, or a section id that isn't one, counts for nothing.
  const bad = el('p', { 'data-studio-field': 'identity.__proto__' }, 'x');
  el('section', { 'data-section-id': 'Not An Id' }, bad);
  assert.equal(targetOf(bad as unknown as Element), null);
});

test('nextPiece: the arrows step and stop at either end, Home and End jump, and any other key is no move', () => {
  const steps: Array<[number, number, string, number | null]> = [
    [4, 0, 'ArrowDown', 1],
    [4, 0, 'ArrowRight', 1],
    [4, 3, 'ArrowDown', 3],
    [4, 2, 'ArrowUp', 1],
    [4, 2, 'ArrowLeft', 1],
    [4, 0, 'ArrowUp', 0],
    [4, 2, 'Home', 0],
    [4, 1, 'End', 3],
    [4, 1, 'Tab', null],
    [4, 1, 'a', null],
    [0, 0, 'ArrowDown', null],
  ];
  for (const [count, at, key, next] of steps) {
    assert.equal(nextPiece(count, at, key), next, `${count} ${at} ${key}`);
  }
});

test('edit on: a click inside a marker or a section is a pick, cancelled; a link outside every marker goes on; edit off, nothing', (t) => {
  const { click, sent, mode, label, bare, space, outside, highlight } = setup(t);
  assert.equal(click(label).defaultPrevented, false, 'off: the link guard has it');
  assert.deepEqual(sent, []);
  mode.set(true);
  const picked = click(label);
  assert.equal(picked.defaultPrevented, true);
  assert.equal(picked.stopped, true);
  assert.deepEqual(last(sent), {
    type: 'picked',
    payload: {
      target: { field: 'links[0].label', item: 'links[0]', section: 'about' },
      rect: { x: 0, y: 0, width: 100, height: 20 },
      text: 'Mail',
      via: 'pointer',
    },
  });
  click(highlight);
  assert.equal(last(sent).payload.text, 'Shipped');
  // The section's own space opens the section.
  click(space);
  assert.deepEqual(last(sent).payload.target, { section: 'about' });
  // A link outside every marker still moves the page, and chrome outside a section is no pick.
  const count = sent.length;
  assert.equal(click(bare).defaultPrevented, false);
  assert.equal(click(outside.children[0]!).defaultPrevented, false);
  assert.equal(sent.length, count);
  // A middle click or a modified one isn't a pick.
  assert.equal(click(label, { button: 1 }).defaultPrevented, false);
  assert.equal(click(label, { metaKey: true }).defaultPrevented, false);
  mode.set(false);
  assert.equal(click(label).defaultPrevented, false);
});

test("a picked text is the piece's text with its spaces squashed, cut at 200 characters", (t) => {
  const { click, sent, mode, tagline, name } = setup(t);
  mode.set(true);
  click(tagline);
  assert.equal(last(sent).payload.text, 'Maps and tides');
  (name as { text: string }).text = 'x '.repeat(150);
  click(name);
  assert.equal((last(sent).payload.text as string).length, 200);
});

test('the pieces rove: focus sends focused, the arrows move it, Enter picks it by keyboard', (t) => {
  const { sent, mode, key, name, tagline, label, highlight, document } = setup(t);
  mode.set(true);
  name.focus();
  assert.deepEqual(last(sent), {
    type: 'focused',
    payload: {
      target: { field: 'identity.name', section: 'about' },
      rect: { x: 0, y: 0, width: 100, height: 20 },
    },
  });
  assert.equal(key('ArrowDown').defaultPrevented, true);
  assert.equal(document.activeElement, tagline);
  assert.equal(tagline.getAttribute('tabindex'), '0');
  assert.equal(name.getAttribute('tabindex'), '-1');
  key('End');
  assert.equal(document.activeElement, highlight);
  key('Home');
  assert.equal(document.activeElement, name);
  key('ArrowRight');
  key('ArrowRight');
  assert.equal(document.activeElement, label);
  assert.equal(key('Enter').defaultPrevented, true);
  assert.deepEqual(last(sent), {
    type: 'picked',
    payload: {
      target: { field: 'links[0].label', item: 'links[0]', section: 'about' },
      rect: { x: 0, y: 0, width: 100, height: 20 },
      text: 'Mail',
      via: 'keyboard',
    },
  });
  // Another key, or a key off a piece, does nothing.
  assert.equal(key('a').defaultPrevented, false);
  mode.set(false);
  assert.equal(key('ArrowDown').defaultPrevented, false);
});

test('focus finds the first piece with the address and focuses it', (t) => {
  const { mode, document, label, name } = setup(t);
  mode.set(true);
  mode.focus({ field: 'links[0].label' });
  assert.equal(document.activeElement, label);
  mode.focus({ field: 'identity.pronouns' });
  assert.equal(document.activeElement, label, 'an address on no piece moves nothing');
  mode.focus({ field: 'identity.name', section: 'about' });
  assert.equal(document.activeElement, name);
});

test('track sends the piece box at once, then at most BOXES_PER_SECOND, and null once it is gone', async (t) => {
  const { mode, sent, win, name } = setup(t);
  mode.set(true);
  mode.track({ field: 'identity.name' });
  assert.deepEqual(last(sent), {
    type: 'box',
    payload: { target: { field: 'identity.name' }, rect: { x: 0, y: 0, width: 100, height: 20 } },
  });
  const boxes = () => sent.filter(({ type }) => type === 'box').length;
  name.rect = { ...name.rect, y: 40 };
  win.fire('scroll', {});
  win.fire('scroll', {});
  win.fire('resize', {});
  assert.equal(boxes(), 1, 'inside one interval nothing more goes at once');
  win.clock += 1000 / BOXES_PER_SECOND;
  await wait(1000 / BOXES_PER_SECOND + 30);
  assert.equal(boxes(), 2, 'one trailing box');
  assert.deepEqual(last(sent).payload.rect, { x: 0, y: 40, width: 100, height: 20 });
  name.connected = false;
  win.clock += 1000;
  win.fire('scroll', {});
  await wait(10);
  assert.deepEqual(last(sent), {
    type: 'box',
    payload: { target: { field: 'identity.name' }, rect: null },
  });
  const after = boxes();
  win.clock += 1000;
  win.fire('scroll', {});
  await wait(10);
  assert.equal(boxes(), after, 'nothing more once it is gone');
  mode.track(null);
});

test('under (hover: hover) a hovered piece gets a dashed outline, and its own inline style comes back', (t) => {
  const { mode, win, name, space } = setup(t);
  mode.set(true);
  name.style.outline = '1px solid red';
  win.fire('pointerover', { target: name });
  assert.equal(name.style.outline, '2px dashed currentColor');
  assert.equal(name.style.outlineOffset, '2px');
  win.fire('pointerout', { target: name });
  assert.equal(name.style.outline, '1px solid red');
  assert.equal(name.style.outlineOffset, '');
  win.fire('pointerover', { target: space });
  assert.equal(space.style.outline, '', 'only a piece');
  win.hover = false;
  win.fire('pointerover', { target: name });
  assert.equal(name.style.outline, '1px solid red', 'no hover, no outline');
});

test("the pieces a page doesn't show (a closed popover's, a hidden span's) are no stop: the arrows step over them, and the first shown piece is the frame's", (t) => {
  const { mode, key, name, tagline, label, document } = setup(t);
  name.shown = false;
  tagline.shown = false;
  mode.set(true);
  assert.equal(label.getAttribute('tabindex'), '0', 'the first piece shown');
  label.focus();
  assert.equal(key('ArrowUp').defaultPrevented, true);
  assert.equal(document.activeElement, label, 'nothing shown before it');
  key('ArrowDown');
  assert.notEqual(document.activeElement, tagline);
});

test("textNodeFor: the one text node an element's text is, through single wrappers; none for split text, an empty element, or an image beside the text", () => {
  const h1 = el('h1', {}, 'Rowan Ito');
  assert.equal(textNodeFor(h1 as unknown as Element), h1.nodes[0]);
  const a = el('a', { href: '/x' }, 'Atlas');
  const h3 = el('h3', {}, a);
  assert.equal(textNodeFor(h3 as unknown as Element), a.nodes[0]);
  assert.equal(textNodeFor(el('p', {}, 'Rowan ', el('b', {}, 'Ito')) as unknown as Element), null);
  assert.equal(textNodeFor(el('p') as unknown as Element), null);
  assert.equal(
    textNodeFor(el('span', {}, el('img', { src: '/a.png' }), 'Atlas') as unknown as Element),
    null,
  );
});

test('show swaps the text of every element marked with the field, all or nothing, where each reads exactly what Studio last knew', (t) => {
  const { mode, name, tagline, document } = setup(t);
  // A second place the name shows, as a footer's.
  const footer = el('b', { 'data-studio-field': 'identity.name' }, 'Rowan Ito');
  document.root.append(footer);
  footer.document = document;
  mode.set(true);
  assert.equal(mode.show('identity.name', 'Rowan Ito', 'Rowan Itō'), true);
  assert.equal(name.textContent, 'Rowan Itō');
  assert.equal(footer.textContent, 'Rowan Itō');
  // What the frame shows isn't what Studio knew: nothing changes.
  assert.equal(mode.show('identity.name', 'Someone else', 'X'), false);
  assert.equal(name.textContent, 'Rowan Itō');
  // One place reads it split: none changes.
  footer.text = '';
  footer.append(el('i', {}, 'Rowan'), ' Itō');
  assert.equal(mode.show('identity.name', 'Rowan Itō', 'R. Itō'), false);
  assert.equal(name.textContent, 'Rowan Itō');
  // Split text of its own (the tagline's <b>), and no element at all, show nothing.
  assert.equal(mode.show('identity.tagline', tagline.textContent, 'Charts'), false);
  assert.equal(mode.show('identity.pronouns', '', 'they/them'), false);
});
