import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { BOXES_PER_SECOND } from './protocol';
import { nextPiece, startEditMode, targetOf, textNodeFor } from './frame-edit';
import { el, FakeDocument, type FakeElement, FakeMutationObserver } from './test-support/fake-dom';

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
  /** What edit mode hears the page change with: the test flushes the document to give it. */
  readonly MutationObserver = FakeMutationObserver;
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
      stopped: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      stopPropagation() {
        event.stopped = true;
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
  const { sent, mode, key, name, tagline, label, link, section, outside, document } = setup(t);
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
  // The page's stops in document order: its section first, the footer's link last.
  key('End');
  assert.equal(document.activeElement, outside.children[0]);
  key('Home');
  assert.equal(document.activeElement, section);
  key('ArrowRight');
  key('ArrowRight');
  key('ArrowRight');
  assert.equal(document.activeElement, link, "the link's item, before its label");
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

test('focus finds the piece with the address, the first shown when none was picked, and focuses it', (t) => {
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

test("the pieces a page doesn't show (a closed popover's, a hidden span's) are no stop: the arrows step over them, and the first shown field is the frame's", (t) => {
  const { mode, key, name, tagline, label, link, section, document } = setup(t);
  name.shown = false;
  tagline.shown = false;
  mode.set(true);
  assert.equal(label.getAttribute('tabindex'), '0', 'the first field shown');
  section.focus();
  assert.equal(key('ArrowDown').defaultPrevented, true);
  assert.equal(document.activeElement, link, 'the hidden name and tagline stepped over');
  key('ArrowDown');
  assert.equal(document.activeElement, label);
});

test("an arrow edit mode moves on is its own: the page's widget that roves its own arrows never sees it (the Phase 3 review's I1)", (t) => {
  const { mode, key, name, tagline, document } = setup(t);
  mode.set(true);
  name.focus();
  const down = key('ArrowDown');
  assert.equal(document.activeElement, tagline);
  assert.equal(down.defaultPrevented, true);
  assert.equal(down.stopped, true, 'the page never sees it');
  // A key edit mode leaves to the page goes on to it.
  assert.equal(key('x').stopped, false);
});

test("a stop focus can't land on is passed over, on the way the key goes, and none landing leaves focus where it was (the Phase 3 review's I2)", (t) => {
  const { mode, key, name, tagline, link, section, document } = setup(t);
  mode.set(true);
  tagline.refusesFocus = true;
  name.focus();
  key('ArrowDown');
  assert.equal(document.activeElement, link, 'the tagline passed over');
  assert.equal(tagline.getAttribute('tabindex'), '-1', 'no Tab stop left on it');
  assert.equal(link.getAttribute('tabindex'), '0');
  key('ArrowUp');
  assert.equal(document.activeElement, name, 'up, the tagline passed over too');
  // Home to the section, which takes no focus either: none lands, and focus stays.
  section.refusesFocus = true;
  key('Home');
  assert.equal(document.activeElement, name);
  assert.equal(name.getAttribute('tabindex'), '0', 'the Tab stop stays where focus is');
  assert.equal(section.getAttribute('tabindex'), '-1');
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

/** A page with copies of one field: a running head the page wrote at runtime first, its Contents entry, its band head. */
function copies() {
  const running = el(
    'span',
    { 'data-studio-field': 'sections[contact].title', 'data-studio-copy': '' },
    'Contact',
  );
  const entry = el(
    'a',
    { href: '#contact', 'data-studio-field': 'sections[contact].title' },
    'Contact',
  );
  const head = el('h2', { 'data-studio-field': 'sections[contact].title' }, 'Contact');
  const section = el('section', { 'data-section-id': 'contact' }, head);
  const root = el('main', {}, el('header', {}, running, el('nav', {}, entry)), section);
  running.rect = { x: 0, y: 0, width: 50, height: 10 };
  entry.rect = { x: 0, y: 20, width: 50, height: 10 };
  head.rect = { x: 0, y: 400, width: 200, height: 30 };
  return { document: new FakeDocument(root), running, entry, head, section };
}

function setupOn(t: { after: (run: () => void) => void }, document: FakeDocument) {
  const win = new FakeWindow(document);
  const sent: Sent[] = [];
  const send = (type: string, payload: unknown): boolean => {
    sent.push({ type, payload: payload as Record<string, unknown> });
    return true;
  };
  const mode = startEditMode(win as unknown as Window, send as never, {
    isLink: (event) => Boolean((event.target as unknown as FakeElement).closest('a[href]')),
  });
  t.after(() => mode.stop());
  const click = (target: FakeElement) => {
    const event = {
      type: 'click',
      button: 0,
      target,
      composedPath: () => [target],
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      stopPropagation() {},
    };
    win.fire('click', event);
    return event;
  };
  const key = (key: string) => {
    const event = {
      key,
      target: document.activeElement,
      defaultPrevented: false,
      stopped: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      stopPropagation() {
        event.stopped = true;
      },
    };
    win.fire('keydown', event);
    return event;
  };
  return { win, sent, mode, click, key };
}

test("a pick tracks and refocuses the copy picked, not the first with its address; gone, the first shown copy; a copy the page made at runtime is no stop and no lookup, but shows the text (the review's I1)", (t) => {
  const dom = copies();
  const { mode, sent, click } = setupOn(t, dom.document);
  mode.set(true);
  assert.equal(dom.running.getAttribute('tabindex'), null, 'a runtime copy is no stop');
  assert.equal(
    dom.entry.getAttribute('tabindex'),
    '0',
    'the first stop is the first copy that is no runtime one',
  );
  // The target as the pick sent it, the copy's index with it.
  const target = { field: 'sections[contact].title', section: 'contact', nth: 1 };
  click(dom.head);
  mode.track(target);
  assert.deepEqual(last(sent).payload.rect, { x: 0, y: 400, width: 200, height: 30 });
  mode.focus(target);
  assert.equal(dom.document.activeElement, dom.head);
  // Focused by key, a copy is the one that comes back too, by the target its focus sent.
  dom.entry.focus();
  mode.focus({ field: 'sections[contact].title' });
  assert.equal(dom.document.activeElement, dom.entry);
  dom.head.focus();
  // Gone (the frame reloaded), the first copy shown that isn't a runtime one.
  dom.head.connected = false;
  mode.track(target);
  assert.deepEqual(last(sent).payload.rect, { x: 0, y: 20, width: 50, height: 10 });
  mode.focus(target);
  assert.equal(dom.document.activeElement, dom.entry);
  dom.head.connected = true;
  assert.equal(mode.show('sections[contact].title', 'Contact', 'Write to me'), true);
  assert.equal(dom.running.textContent, 'Write to me', 'show reaches the runtime copy');
});

/** A section with the page's own controls: a fold, a button, a flagged control, a text field, a tab, and a work card that is a button. */
function controls() {
  const summary = el('summary', {}, 'Show the skills');
  const skill = el('span', { 'data-studio-field': 'practice.skills[0].name' }, 'Mapping');
  const fold = el('details', {}, summary, el('div', {}, skill));
  const button = el('button', {}, el('span', {}, 'Next'));
  const flagged = el('div', { 'data-studio-control': '' }, 'Palette');
  const input = el('input', { type: 'text' });
  const tab = el('div', { role: 'tab' }, 'Works');
  const title = el('span', { 'data-studio-field': 'works[atlas].title' }, 'Atlas');
  const card = el('button', { 'data-studio-item': 'works[atlas]' }, title);
  const space = el('div', {}, 'decoration');
  const section = el(
    'section',
    { 'data-section-id': 'skills' },
    fold,
    button,
    flagged,
    input,
    tab,
    card,
    space,
  );
  const root = el('main', {}, section);
  return {
    document: new FakeDocument(root),
    summary,
    skill,
    fold,
    button,
    flagged,
    input,
    tab,
    title,
    card,
    space,
    section,
  };
}

test("the page's own controls outside every marker are the page's: a click on one goes on, a click inside a marker is still a pick, and bare space opens the section (the review's I2)", (t) => {
  const dom = controls();
  const { mode, sent, click } = setupOn(t, dom.document);
  mode.set(true);
  for (const control of [
    dom.summary,
    dom.button,
    dom.button.children[0]!,
    dom.flagged,
    dom.input,
    dom.tab,
  ]) {
    assert.equal(click(control).defaultPrevented, false, control.localName);
  }
  assert.equal(sent.length, 0, 'nothing picked');
  assert.equal(click(dom.skill).defaultPrevented, true);
  assert.deepEqual(last(sent).payload.target, {
    field: 'practice.skills[0].name',
    section: 'skills',
  });
  assert.equal(
    click(dom.title).defaultPrevented,
    true,
    "a marker inside a control is the marker's",
  );
  assert.equal(
    click(dom.card).defaultPrevented,
    true,
    "a control that is an item's root is the item's",
  );
  assert.deepEqual(last(sent).payload.target, { item: 'works[atlas]', section: 'skills' });
  click(dom.space);
  assert.deepEqual(last(sent).payload.target, { section: 'skills' });
});

test("by key, the page's controls are stops in the roving order: Enter on one is its own, a text field keeps its caret's keys, and a fold's pieces join once it opens (the review's I2)", (t) => {
  const dom = controls();
  const { mode, sent, key } = setupOn(t, dom.document);
  dom.skill.shown = false;
  mode.set(true);
  dom.summary.focus();
  assert.equal(sent.length, 0, 'a control says nothing to Studio');
  assert.equal(key('Enter').defaultPrevented, false, "Enter on a summary is the summary's");
  assert.equal(sent.length, 0);
  assert.equal(key('ArrowDown').defaultPrevented, true);
  assert.equal(dom.document.activeElement, dom.button, 'the folded skill stepped over');
  key('ArrowUp');
  dom.skill.shown = true;
  key('ArrowDown');
  assert.equal(dom.document.activeElement, dom.skill, 'opened, its piece is a stop');
  dom.input.focus();
  assert.equal(key('ArrowLeft').defaultPrevented, false, "a text field's caret keys are its own");
  assert.equal(dom.document.activeElement, dom.input);
  dom.tab.focus();
  key('ArrowDown');
  assert.equal(dom.document.activeElement, dom.card);
});

test("sections and items are stops too: focus says which, Enter opens it by keyboard (the review's M11)", (t) => {
  const { mode, sent, key, section, link } = setup(t);
  mode.set(true);
  section.focus();
  assert.deepEqual(last(sent), {
    type: 'focused',
    payload: { target: { section: 'about' }, rect: { x: 0, y: 0, width: 100, height: 20 } },
  });
  assert.equal(key('Enter').defaultPrevented, true);
  assert.deepEqual(last(sent).payload, {
    target: { section: 'about' },
    rect: { x: 0, y: 0, width: 100, height: 20 },
    text: (section.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    via: 'keyboard',
  });
  link.focus();
  assert.deepEqual(last(sent).payload.target, { item: 'links[0]', section: 'about' });
  key('Enter');
  assert.equal(last(sent).type, 'picked');
  assert.deepEqual(last(sent).payload.target, { item: 'links[0]', section: 'about' });
});

test("show refuses a marker the composition derives its text for: nothing changes, and the reload brings the text (the review's I3)", (t) => {
  const { mode, document, name } = setup(t);
  const derived = el(
    'b',
    { 'data-studio-field': 'identity.name', 'data-studio-derived': '' },
    'Rowan Ito',
  );
  document.root.append(derived);
  derived.document = document;
  mode.set(true);
  assert.equal(mode.show('identity.name', 'Rowan Ito', 'Rowan Itō'), false);
  assert.equal(name.textContent, 'Rowan Ito');
  assert.equal(derived.textContent, 'Rowan Ito');
});

test("a pick on a derived field's marker says so, for Studio to check it against the whole value; a plain one doesn't (the fix-pass check's N1)", (t) => {
  const { click, sent, mode, label, document } = setup(t);
  const rest = el(
    'p',
    { 'data-studio-field': 'sections[about].body', 'data-studio-derived': '' },
    'Each one takes a week.',
  );
  document.root.append(rest);
  rest.document = document;
  mode.set(true);
  click(rest);
  assert.equal(last(sent).type, 'picked');
  assert.equal(last(sent).payload.derived, true);
  assert.equal(last(sent).payload.text, 'Each one takes a week.');
  click(label);
  assert.equal('derived' in last(sent).payload, false);
});

test("a pick and a focus say which copy of their address the piece is; after a reload, track and focus find that copy by its index, runtime copies not counted (the fix-pass check's N1)", (t) => {
  const dom = copies();
  const { mode, sent, click } = setupOn(t, dom.document);
  mode.set(true);
  click(dom.head);
  assert.deepEqual(last(sent).payload.target, {
    field: 'sections[contact].title',
    section: 'contact',
    nth: 1,
  });
  // The first copy says no index: none is the first.
  dom.entry.focus();
  assert.deepEqual(last(sent).payload.target, { field: 'sections[contact].title' });
  // A new document: nothing picked in it yet, the copy found by its index.
  const fresh = copies();
  const after = setupOn(t, fresh.document);
  after.mode.set(true);
  // An index past the copies there are: the first shown copy.
  after.mode.focus({ field: 'sections[contact].title', nth: 9 });
  assert.equal(fresh.document.activeElement, fresh.entry);
  const target = { field: 'sections[contact].title', section: 'contact', nth: 1 };
  after.mode.track(target);
  assert.deepEqual(last(after.sent), {
    type: 'box',
    payload: { target, rect: { x: 0, y: 400, width: 200, height: 30 } },
  });
  after.mode.focus(target);
  assert.equal(fresh.document.activeElement, fresh.head);
  // A copy the page doesn't show: the first one it does, its box saying which copy it is, so
  // Studio, which tracks the other, moves nothing for it.
  const folded = copies();
  folded.head.shown = false;
  const another = setupOn(t, folded.document);
  another.mode.set(true);
  another.mode.track({ field: 'sections[contact].title', section: 'contact', nth: 1 });
  assert.deepEqual(last(another.sent).payload, {
    target: { field: 'sections[contact].title' },
    rect: { x: 0, y: 20, width: 50, height: 10 },
  });
});

test("the arrows leave the page's form controls but where they type: a checkbox or a radio roves, a single-line field gives Up and Down to the roving and keeps Left, Right, Home and End, a text area or a list box keeps them all (the fix-pass check's N5)", (t) => {
  const viewed = el('input', { type: 'checkbox' });
  const choice = el('input', { type: 'radio' });
  const search = el('input', { type: 'search' });
  const plain = el('input', {});
  const notes = el('textarea', {});
  const pick = el('select', {});
  const count = el('input', { type: 'number' });
  const title = el('span', { 'data-studio-field': 'identity.name' }, 'Rowan');
  const root = el(
    'main',
    {},
    el(
      'section',
      { 'data-section-id': 'top' },
      viewed,
      choice,
      search,
      plain,
      notes,
      pick,
      count,
      title,
    ),
  );
  const document = new FakeDocument(root);
  const { mode, key } = setupOn(t, document);
  mode.set(true);
  viewed.focus();
  assert.equal(key('ArrowDown').defaultPrevented, true, 'a checkbox roves');
  assert.equal(document.activeElement, choice);
  assert.equal(key('ArrowDown').defaultPrevented, true, 'a radio roves');
  assert.equal(document.activeElement, search);
  for (const caret of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    assert.equal(key(caret).defaultPrevented, false, `a search field keeps ${caret}`);
    assert.equal(document.activeElement, search);
  }
  assert.equal(key('ArrowDown').defaultPrevented, true, 'Down leaves a single-line field');
  assert.equal(document.activeElement, plain, 'a field with no type is text');
  key('ArrowDown');
  assert.equal(document.activeElement, notes);
  for (const own of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
    assert.equal(key(own).defaultPrevented, false, `a text area keeps ${own}`);
  }
  pick.focus();
  assert.equal(key('ArrowDown').defaultPrevented, false, 'a list box keeps its arrows');
  count.focus();
  assert.equal(key('ArrowUp').defaultPrevented, false, 'a number field steps its number');
});

/** Each element of `document` whose tabindex is "0": the frame's Tab stops. */
const tabStops = (document: FakeDocument) =>
  document.all().filter((element) => element.getAttribute('tabindex') === '0');

test("a Tab stop the page makes once edit mode is on steps out of the order, the frame's stays where it was, and the page's value comes back with edit mode off (PR #336)", (t) => {
  const { mode, document, name, bare, space, label } = setup(t);
  mode.set(true);
  assert.deepEqual(tabStops(document), [name]);
  // A composition's script that runs late: a tab list's current tab, a scroll region.
  bare.setAttribute('tabindex', '0');
  space.setAttribute('tabindex', '0');
  document.flush();
  assert.deepEqual(tabStops(document), [name], 'the frame is still one Tab stop, on its own');
  assert.equal(bare.getAttribute('tabindex'), '-1');
  assert.equal(space.getAttribute('tabindex'), '-1');
  mode.set(false);
  assert.equal(bare.getAttribute('tabindex'), '0', "the page's own, given back");
  assert.equal(space.getAttribute('tabindex'), '0');
  assert.equal(label.getAttribute('tabindex'), '3');
  assert.equal(name.getAttribute('tabindex'), null);
});

test("edit mode's own moves are no page change: what comes back with edit mode off is the page's own", (t) => {
  const { mode, document, key, name, tagline, label, bare } = setup(t);
  mode.set(true);
  name.focus();
  key('ArrowDown');
  document.flush();
  assert.equal(document.activeElement, tagline);
  assert.deepEqual(tabStops(document), [tagline]);
  key('End');
  key('Home');
  document.flush();
  assert.equal(tabStops(document).length, 1);
  mode.set(false);
  assert.equal(name.getAttribute('tabindex'), null);
  assert.equal(tagline.getAttribute('tabindex'), null);
  assert.equal(label.getAttribute('tabindex'), '3');
  assert.equal(bare.getAttribute('tabindex'), null);
});

test('a control the page adds once edit mode is on joins the stops in document order, out of the Tab order, and leaves as it came', (t) => {
  const { mode, document, key, name, highlight, section, outside } = setup(t);
  mode.set(true);
  const late = el('button', {}, 'Copy');
  section.append(late);
  document.flush();
  assert.equal(late.getAttribute('tabindex'), '-1');
  assert.deepEqual(tabStops(document), [name]);
  highlight.focus();
  key('ArrowDown');
  assert.equal(document.activeElement, late, 'after the last piece, before the footer');
  key('ArrowDown');
  assert.equal(document.activeElement, outside.children[0]);
  mode.set(false);
  assert.equal(late.getAttribute('tabindex'), null);
});

test('an element whose tabindex the page keeps taking back is left to the page, so edit mode and the page never trade it without end', (t) => {
  const { mode, document, name, bare } = setup(t);
  mode.set(true);
  for (let round = 0; round < 60; round += 1) {
    bare.setAttribute('tabindex', '0');
    document.flush();
  }
  assert.equal(bare.getAttribute('tabindex'), '0');
  assert.equal(name.getAttribute('tabindex'), '0', "the frame's stop stays where it was");
});
