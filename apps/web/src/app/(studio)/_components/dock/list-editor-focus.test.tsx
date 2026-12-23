import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { parseSource } from '@portfolio/schema';
import { ListEditor } from './list-editor';

// Focus follows a list's edit (Studio v1.1, §5.4.5) on a busy machine too. A commit at default
// priority, such as the shell's on a save's answer, runs its effects in a scheduler task of its
// own, after it commits (React DOM's commitRoot: scheduleCallback(NormalPriority,
// flushPassiveEffects)). A click or a key the browser hands the page before that task comes
// first: its handler sets the landing and sends the edit, and React, starting the edit's render
// (performSyncWorkOnRoot), first runs the earlier commit's effects, on rows that don't hold the
// edit yet. In a browser that order is a matter of load: 2 of 20 at 1 CPU in CI's image, where a
// probe build caught the shell's commit on a save's answer, "Draft saved, version 2." to
// "version 3.", and its preview key, draft:1 to draft:2. These tests make it every run, in React
// DOM over a page of plain nodes, on the real scheduler.

Object.assign(globalThis, { React });

const ELEMENT = 1;
const TEXT_NODE = 3;
const DOCUMENT = 9;
const HTML = 'http://www.w3.org/1999/xhtml';

interface FakeEvent {
  readonly type: string;
  readonly target: FakeNode;
  currentTarget: FakeNode | null;
  eventPhase: number;
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  defaultPrevented: boolean;
  readonly timeStamp: number;
  readonly isTrusted: boolean;
  stopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [key: string]: unknown;
}

type Listener = { readonly run: (event: FakeEvent) => void; readonly capture: boolean };

/** One compound of a selector: `:scope`, a tag, classes, attributes, an `:is()` of tags. */
interface Compound {
  scope: boolean;
  tag: string | null;
  readonly classes: string[];
  readonly attributes: Array<readonly [string, string | null]>;
  is: string[] | null;
}

/** The selectors ListEditor and these tests ask: compounds joined by `>` or a space. */
function parseSelector(selector: string): { parts: Compound[]; joins: Array<'>' | ' '> } {
  const fresh = (): Compound => ({
    scope: false,
    tag: null,
    classes: [],
    attributes: [],
    is: null,
  });
  const parts: Compound[] = [];
  const joins: Array<'>' | ' '> = [];
  const text = selector.trim();
  let current = fresh();
  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    if (rest[0] === ' ' || rest[0] === '>') {
      const join = /^[\s>]+/.exec(rest)![0];
      parts.push(current);
      joins.push(join.includes('>') ? '>' : ' ');
      current = fresh();
      at += join.length;
    } else if (rest.startsWith(':scope')) {
      current.scope = true;
      at += ':scope'.length;
    } else if (rest.startsWith(':is(')) {
      const end = rest.indexOf(')');
      current.is = rest
        .slice(':is('.length, end)
        .split(',')
        .map((tag) => tag.trim());
      at += end + 1;
    } else {
      const found =
        /^\.([\w-]+)/.exec(rest) ??
        /^\[([\w-]+)(?:="([^"]*)")?\]/.exec(rest) ??
        /^[\w-]+/.exec(rest);
      assert.ok(found, `a selector this page reads, not ${selector}`);
      if (rest[0] === '.') current.classes.push(found[1]!);
      else if (rest[0] === '[') current.attributes.push([found[1]!, found[2] ?? null]);
      else current.tag = found[0];
      at += found[0].length;
    }
  }
  parts.push(current);
  return { parts, joins };
}

class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  nodeValue: string | null = null;
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Listener[]>();
  readonly style: Record<string, string> = {};
  scrollLeft = 0;
  scrollTop = 0;
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
    public ownerDocument: FakeDocument | null,
    readonly namespaceURI: string | null = HTML,
  ) {}
  get tagName() {
    return this.nodeName;
  }
  get localName() {
    return this.nodeName.toLowerCase();
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): FakeNode | null {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get parentElement(): FakeNode | null {
    return this.parentNode?.nodeType === ELEMENT ? this.parentNode : null;
  }
  get textContent(): string {
    return this.nodeType === TEXT_NODE
      ? (this.nodeValue ?? '')
      : this.childNodes.map((child) => child.textContent).join('');
  }
  set textContent(text: string) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (text !== '') this.appendChild(this.ownerDocument!.createTextNode(text));
  }
  appendChild(child: FakeNode) {
    return this.insertBefore(child, null);
  }
  insertBefore(child: FakeNode, before: FakeNode | null) {
    child.parentNode?.removeChild(child);
    const at = before === null ? this.childNodes.length : this.childNodes.indexOf(before);
    this.childNodes.splice(at, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: FakeNode) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
    return child;
  }
  contains(node: FakeNode | null): boolean {
    for (let at = node; at; at = at.parentNode) if (at === this) return true;
    return false;
  }
  getRootNode(): FakeNode {
    return this.ownerDocument ?? this;
  }
  setAttribute(name: string, value: unknown) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  addEventListener(type: string, run: (event: FakeEvent) => void, options?: unknown) {
    const capture =
      typeof options === 'boolean' ? options : Boolean((options as { capture?: boolean })?.capture);
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), { run, capture }]);
  }
  removeEventListener(type: string, run: (event: FakeEvent) => void) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((listener) => listener.run !== run),
    );
  }
  focus() {
    this.ownerDocument!.activeElement = this;
  }
  blur() {
    const page = this.ownerDocument!;
    if (page.activeElement === this) page.activeElement = page.body;
  }
  /** Every node below this one, in document order. */
  all(): FakeNode[] {
    return this.childNodes.flatMap((child) => [child, ...child.all()]);
  }
  querySelectorAll(selector: string): FakeNode[] {
    const parsed = parseSelector(selector);
    const matches = (node: FakeNode, at: number): boolean => {
      const part = parsed.parts[at]!;
      if (node.nodeType !== ELEMENT) return false;
      if (part.scope && node !== this) return false;
      if (part.tag !== null && node.localName !== part.tag) return false;
      if (part.is !== null && !part.is.includes(node.localName)) return false;
      const classes = (node.getAttribute('class') ?? '').split(/\s+/);
      if (!part.classes.every((name) => classes.includes(name))) return false;
      if (
        !part.attributes.every(([name, value]) =>
          value === null ? node.hasAttribute(name) : node.getAttribute(name) === value,
        )
      )
        return false;
      if (at === 0) return true;
      if (parsed.joins[at - 1] === '>')
        return node.parentNode !== null && matches(node.parentNode, at - 1);
      for (let up = node.parentNode; up; up = up.parentNode) if (matches(up, at - 1)) return true;
      return false;
    };
    return this.all().filter((node) => matches(node, parsed.parts.length - 1));
  }
  querySelector(selector: string): FakeNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/** An input's own properties, as React DOM sets them and ListEditor reads them. */
class FakeInput extends FakeNode {
  value = '';
  defaultValue = '';
  type = 'text';
  selectionStart = 0;
  selectionEnd = 0;
  setSelectionRange(start: number, end: number) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
}

class FakeDocument extends FakeNode {
  /** A browser's `input` event, as React DOM asks `'oninput' in document`: else it takes old IE's path. */
  oninput = null;
  activeElement: FakeNode;
  readonly documentElement: FakeNode;
  readonly body: FakeNode;
  defaultView: Record<string, unknown> | null = null;
  constructor() {
    super(DOCUMENT, '#document', null, null);
    this.documentElement = new FakeNode(ELEMENT, 'HTML', this);
    this.body = new FakeNode(ELEMENT, 'BODY', this);
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(tag: string) {
    const name = tag.toUpperCase();
    return name === 'INPUT'
      ? new FakeInput(ELEMENT, name, this)
      : new FakeNode(ELEMENT, name, this);
  }
  createElementNS(namespace: string, tag: string) {
    return new FakeNode(ELEMENT, tag, this, namespace);
  }
  createTextNode(text: string) {
    const node = new FakeNode(TEXT_NODE, '#text', this, null);
    node.nodeValue = text;
    return node;
  }
}

/** Dispatches `type` at `target` as a browser does: capture down to it, then bubble up. */
function fire(target: FakeNode, type: string, init: Record<string, unknown> = {}): FakeEvent {
  const event: FakeEvent = {
    type,
    target,
    currentTarget: null,
    eventPhase: 0,
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    timeStamp: performance.now(),
    isTrusted: true,
    stopped: false,
    button: 0,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.stopped = true;
    },
    ...init,
  };
  const path: FakeNode[] = [];
  for (let at: FakeNode | null = target; at; at = at.parentNode) path.push(at);
  const run = (node: FakeNode, capture: boolean) => {
    event.currentTarget = node;
    for (const listener of node.listeners.get(type) ?? [])
      if (listener.capture === capture) listener.run(event);
  };
  for (const node of [...path].reverse()) if (!event.stopped) run(node, true);
  for (const node of path) if (!event.stopped) run(node, false);
  return event;
}

// The page React DOM renders into, for the whole file: React DOM reads whether there's a DOM once,
// as it loads.
const page = new FakeDocument();
const fakeWindow: Record<string, unknown> = {
  document: page,
  HTMLIFrameElement: class {},
  event: undefined,
  addEventListener() {},
  removeEventListener() {},
};
page.defaultView = fakeWindow;
Object.assign(globalThis, {
  window: fakeWindow,
  document: page,
  HTMLInputElement: FakeInput,
});

const TEXT = `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: Rowan
sections:
  - kind: fun-facts
    id: off-the-page
    items:
      - Bakes bread
      - Climbs walls
`;
const LINES = { kind: 'list', of: { kind: 'text', long: false } } as const;

/** What a test drives the list's page with. */
class Page {
  /** The input the next unrelated commit runs after it commits, before its effects run. */
  private slow: (() => void) | null = null;
  /** An unrelated state change, at default priority: as a save's answer comes in. */
  unrelated: () => void = () => {};
  /** The list's text as the page holds it now. */
  text = TEXT;
  /** The text before the input a test drives: a commit holding other text holds the edit. */
  before = TEXT;
  /** The page as it renders: its unrelated change, and its text. */
  attach(unrelated: () => void, text: string) {
    this.unrelated = unrelated;
    this.text = text;
  }
  /** `input` waits for the next unrelated commit. */
  hold(input: () => void) {
    this.slow = input;
  }
  /** The input that waits, once. */
  take() {
    const input = this.slow;
    this.slow = null;
    return input;
  }
  get holding() {
    return this.slow !== null;
  }
}

/**
 * The list's page: the document's text in state, as Studio's shell holds it, and an unrelated
 * piece of state beside it. `refuse` leaves the text as it was, as a page that doesn't take an
 * edit does; `overtake`, text another edit sets in the same batch, after the list's. Each effect
 * run after a commit is logged, and each edit the list sends.
 */
function ListPage({
  controls,
  log,
  refuse = false,
  overtake,
}: {
  readonly controls: Page;
  readonly log: string[];
  readonly refuse?: boolean;
  readonly overtake?: string;
}) {
  const [text, setText] = React.useState(TEXT);
  const [tick, setTick] = React.useState(0);
  const parsed = React.useMemo(() => parseSource(text, 'yaml'), [text]);
  controls.attach(() => setTick((value) => value + 1), text);
  return (
    <>
      <ListEditor
        document={{ format: 'yaml', sourceText: text }}
        data={parsed.ok ? parsed.data : null}
        pointer="/sections/0/items"
        label="Items"
        shape={LINES}
        readOnly={false}
        onEdit={(sourceText) => {
          log.push('the list sent its edit');
          if (!refuse) setText(sourceText);
          if (overtake !== undefined) setText(overtake);
        }}
      />
      <Commits controls={controls} log={log} tick={tick} edited={text !== controls.before} />
    </>
  );
}

/** Logs each commit's effects as they run; makes the unrelated commit a slow one. */
function Commits({
  controls,
  log,
  tick,
  edited,
}: {
  readonly controls: Page;
  readonly log: string[];
  readonly tick: number;
  readonly edited: boolean;
}) {
  React.useLayoutEffect(() => {
    if (tick === 0) return;
    const input = controls.take();
    if (!input) return;
    // A commit at default priority, as a save's answer renders, runs its effects in a scheduler
    // task of their own, after it commits. Input the browser hands the page before that task, as
    // on a busy machine, comes first: here, every time.
    queueMicrotask(input);
  }, [tick, controls]);
  React.useEffect(() => {
    log.push(`effects of a commit ${edited ? 'with' : 'without'} the edit (unrelated ${tick})`);
  });
  return null;
}

/**
 * What has focus, by its name and row: `Line 3 (row 2)`, `Add a line to Items`. Never the node
 * itself in an assertion, whose failure message would walk every node and fiber.
 */
function focused(): string {
  const node = page.activeElement;
  const label = node.getAttribute('aria-label') ?? node.localName;
  let row: string | null = null;
  for (let at: FakeNode | null = node; at && row === null; at = at.parentNode)
    row = at.getAttribute('data-item');
  return row === null ? label : `${label} (row ${row})`;
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 5));

async function until(check: () => boolean, what: string) {
  for (let tries = 0; tries < 400; tries += 1) {
    if (check()) return;
    await turn();
  }
  assert.fail(`never: ${what}`);
}

/** The list on its page, mounted, its effects run. */
async function mount({ refuse = false, overtake }: { refuse?: boolean; overtake?: string } = {}) {
  const container = page.createElement('div');
  page.body.appendChild(container);
  const controls = new Page();
  const log: string[] = [];
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(container as unknown as Element);
  root.render(<ListPage controls={controls} log={log} refuse={refuse} overtake={overtake} />);
  await until(() => log.length > 0, 'the list mounts');
  const own = (selector: string) => {
    const found = container.querySelector(selector);
    assert.ok(found, selector);
    return found;
  };
  const line = (index: number) =>
    own(`[data-item="${index}"] > [data-control="line"]`) as FakeInput;
  return {
    controls,
    log,
    own,
    line,
    /** From here, the log starts again and a commit holding other text holds the edit. */
    mark() {
      log.length = 0;
      controls.before = controls.text;
    },
    /** `input` arrives after an unrelated commit commits, and before its effects run. */
    async racing(input: () => void, settled: () => boolean) {
      log.length = 0;
      controls.before = controls.text;
      controls.hold(input);
      controls.unrelated();
      await until(() => !controls.holding && settled(), 'the input and its edit settle');
      await turn();
    },
    async unmount() {
      root.unmount();
      await turn();
      container.parentNode?.removeChild(container);
    },
  };
}

const lines = (text: string) =>
  (parseSource(text, 'yaml') as { data: { sections: { items: string[] }[] } }).data.sections[0]!
    .items;

test("Add a line's new line takes focus, though an unrelated commit's effects run after the click and before the edit renders", async () => {
  const list = await mount();
  try {
    const add = list.own('[aria-label="Add a line to Items"]');
    // With nothing in between, the new line takes focus.
    add.focus();
    list.mark();
    fire(add, 'click');
    await until(() => lines(list.controls.text).length === 3, 'the new line');
    await turn();
    assert.deepEqual(list.log, [
      'the list sent its edit',
      'effects of a commit with the edit (unrelated 0)',
    ]);
    assert.equal(focused(), 'Line 3 (row 2)', 'the new line has focus');
    add.focus();
    await list.racing(
      () => fire(add, 'click'),
      () => lines(list.controls.text).length === 4,
    );
    // Which commit's effects ran in between: the unrelated one's, from before the click, which
    // React ran as the edit's render started, after the click had set the landing.
    assert.deepEqual(list.log, [
      'the list sent its edit',
      'effects of a commit without the edit (unrelated 1)',
      'effects of a commit with the edit (unrelated 1)',
    ]);
    assert.equal(focused(), 'Line 4 (row 3)', 'the new line has focus');
  } finally {
    await list.unmount();
  }
});

const ENTER = { key: 'Enter', keyCode: 13, which: 13, isComposing: false };
const BACKSPACE = { key: 'Backspace', keyCode: 8, which: 8, isComposing: false };

test('Enter in the last line gives the new line after it focus, though an unrelated commit comes in between; in a line before, the next line', async () => {
  const list = await mount();
  try {
    // The new line is a new row: none of the rows before the edit is it.
    const last = list.line(1);
    last.focus();
    await list.racing(
      () => fire(last, 'keydown', ENTER),
      () => lines(list.controls.text).length === 3,
    );
    assert.deepEqual(lines(list.controls.text), ['Bakes bread', 'Climbs walls', '']);
    assert.equal(focused(), 'Line 3 (row 2)', 'the new line has focus');
    // In a line before the last, the next row is there before the edit too.
    const first = list.line(0);
    first.focus();
    await list.racing(
      () => fire(first, 'keydown', ENTER),
      () => lines(list.controls.text).length === 4,
    );
    assert.deepEqual(lines(list.controls.text), ['Bakes bread', '', 'Climbs walls', '']);
    assert.equal(focused(), 'Line 2 (row 1)', 'the new line has focus');
  } finally {
    await list.unmount();
  }
});

test('Backspace in an empty line removes it, the line before taking focus at its end, though an unrelated commit comes in between', async () => {
  const list = await mount();
  try {
    const last = list.line(1);
    last.focus();
    fire(last, 'keydown', ENTER);
    await until(() => lines(list.controls.text).length === 3, 'the new line');
    await turn();
    assert.equal(focused(), 'Line 3 (row 2)');
    const empty = list.line(2);
    await list.racing(
      () => fire(empty, 'keydown', BACKSPACE),
      () => lines(list.controls.text).length === 2,
    );
    const before = list.line(1);
    assert.equal(focused(), 'Line 2 (row 1)', 'the line before has focus');
    assert.equal(before.selectionStart, 'Climbs walls'.length, 'at its end');
    assert.equal(before.selectionEnd, 'Climbs walls'.length);
  } finally {
    await list.unmount();
  }
});

test('Move down and Move up keep focus on the moved item, and Remove on the row after, though an unrelated commit comes in between', async () => {
  const list = await mount();
  try {
    const down = list.own('[aria-label="Move Bakes bread down"]');
    down.focus();
    await list.racing(
      () => fire(down, 'click'),
      () => lines(list.controls.text)[0] === 'Climbs walls',
    );
    assert.equal(focused(), 'Move Bakes bread down (row 1)', 'the moved item, now second');
    const up = list.own('[aria-label="Move Bakes bread up"]');
    up.focus();
    await list.racing(
      () => fire(up, 'click'),
      () => lines(list.controls.text)[0] === 'Bakes bread',
    );
    assert.equal(focused(), 'Move Bakes bread up (row 0)', 'the moved item, first again');
    const remove = list.own('[aria-label="Remove Bakes bread"]');
    remove.focus();
    await list.racing(
      () => fire(remove, 'click'),
      () => lines(list.controls.text).length === 1,
    );
    assert.equal(focused(), 'Remove Climbs walls (row 0)', 'the row after, now first');
  } finally {
    await list.unmount();
  }
});

test("an edit the page doesn't take moves no focus later: once the reader has moved on, a later commit leaves focus where they put it", async () => {
  const list = await mount({ refuse: true });
  try {
    const add = list.own('[aria-label="Add a line to Items"]');
    add.focus();
    fire(add, 'click');
    await turn();
    assert.equal(lines(list.controls.text).length, 2, 'the page kept its text');
    // The reader moves on, to the first line, and something else on the page commits.
    const first = list.line(0);
    first.focus();
    list.log.length = 0;
    list.controls.unrelated();
    await until(() => list.log.length > 0, 'the unrelated commit');
    await turn();
    assert.equal(focused(), 'Line 1 (row 0)', 'still where the reader put it');
  } finally {
    await list.unmount();
  }
});

test('an edit another overtakes before it renders moves no focus: the commit holds the other text, and focus stays where it was', async () => {
  // Another edit in the same batch, after the list's: four items, so a row is where Add's new line
  // would have been.
  const list = await mount({
    overtake: TEXT.replace(
      '      - Climbs walls\n',
      '      - Climbs walls\n      - Swims\n      - Sings\n',
    ),
  });
  try {
    const add = list.own('[aria-label="Add a line to Items"]');
    add.focus();
    list.mark();
    fire(add, 'click');
    await until(() => lines(list.controls.text).length === 4, 'the other edit');
    await turn();
    assert.deepEqual(lines(list.controls.text), ['Bakes bread', 'Climbs walls', 'Swims', 'Sings']);
    assert.equal(focused(), 'Add a line to Items', "still on Add, never on a line it didn't add");
  } finally {
    await list.unmount();
  }
});
