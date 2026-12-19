// A stand-in DOM for the frame's edit mode (frame-edit.test.ts, frame-channel.test.ts): elements
// with attributes, a parent, text, a box, an inline style and focus, and a document that finds
// them by the selectors edit mode uses: a tag, `[name]` and `[name="value"]`, compounded and
// listed with commas. A FakeMutationObserver hears a document's attribute changes and added
// elements, given to it when the test flushes the document. Tests alone import it.

/** One compound selector: a tag or none, and attribute tests. */
function compound(element: FakeElement, selector: string): boolean {
  const tag = /^[a-z][a-z0-9-]*/.exec(selector)?.[0];
  if (tag && element.localName !== tag) return false;
  const rest = selector.slice(tag?.length ?? 0);
  const tests = [...rest.matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/g)];
  if (tests.map(([whole]) => whole).join('') !== rest) {
    throw new Error(`the fake DOM reads no selector like ${selector}`);
  }
  return tests.every(([, name, value]) =>
    value === undefined ? element.hasAttribute(name!) : element.getAttribute(name!) === value,
  );
}

export function matches(element: FakeElement, selector: string): boolean {
  return selector.split(',').some((part) => compound(element, part.trim()));
}

export interface FakeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A text node: its data, which a test or the frame may set. */
export class FakeText {
  readonly nodeType = 3;
  parent: FakeElement | null = null;
  constructor(public data: string) {}
  get textContent(): string {
    return this.data;
  }
}

export class FakeElement {
  readonly nodeType = 1;
  parent: FakeElement | null = null;
  /** Its child elements and text nodes, in order. */
  readonly nodes: Array<FakeElement | FakeText> = [];
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, string> = { outline: '', outlineOffset: '' };
  rect: FakeRect = { x: 0, y: 0, width: 100, height: 20 };
  connected = true;
  /** False for an element the page doesn't show: display none, a closed popover. */
  shown = true;
  /** Whether focus can't land on it, as on a piece that hides once focus leaves its control. */
  refusesFocus = false;
  document: FakeDocument | null = null;
  /** The document it's in, as a DOM element's own. */
  get ownerDocument(): FakeDocument | null {
    return this.document;
  }
  constructor(
    readonly localName: string,
    attributes: Record<string, string> = {},
  ) {
    for (const [name, value] of Object.entries(attributes)) this.attributes.set(name, value);
  }
  get children(): FakeElement[] {
    return this.nodes.filter((node): node is FakeElement => node instanceof FakeElement);
  }
  get childNodes(): Array<FakeElement | FakeText> {
    return [...this.nodes];
  }
  /** Its own text; set, it replaces its own text with one run, before its child elements. */
  get text(): string {
    return this.nodes
      .filter((node): node is FakeText => node instanceof FakeText)
      .map(({ data }) => data)
      .join('');
  }
  set text(value: string) {
    const elements = this.children;
    this.nodes.length = 0;
    this.append(value, ...elements);
  }
  get isConnected(): boolean {
    return this.connected && (this.parent === null || this.parent.isConnected);
  }
  get textContent(): string {
    return this.nodes.map((node) => node.textContent).join('');
  }
  append(...nodes: Array<FakeElement | FakeText | string>): this {
    const added: Array<FakeElement | FakeText> = [];
    for (const node of nodes) {
      const child = typeof node === 'string' ? new FakeText(node) : node;
      child.parent = this;
      this.nodes.push(child);
      added.push(child);
    }
    if (this.document) {
      for (const child of added) if (child instanceof FakeElement) this.document.adopt(child);
      this.document.changed({
        type: 'childList',
        target: this,
        addedNodes: added,
        removedNodes: [],
      });
    }
    return this;
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  setAttribute(name: string, value: string): void {
    const oldValue = this.getAttribute(name);
    this.attributes.set(name, String(value));
    this.document?.changed({ type: 'attributes', target: this, attributeName: name, oldValue });
  }
  removeAttribute(name: string): void {
    if (!this.attributes.has(name)) return;
    const oldValue = this.getAttribute(name);
    this.attributes.delete(name);
    this.document?.changed({ type: 'attributes', target: this, attributeName: name, oldValue });
  }
  matches(selector: string): boolean {
    return matches(this, selector);
  }
  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    return this.parent?.closest(selector) ?? null;
  }
  contains(other: FakeElement | null): boolean {
    for (let at = other; at; at = at.parent) if (at === this) return true;
    return false;
  }
  checkVisibility(): boolean {
    return this.shown && (this.parent?.checkVisibility() ?? true);
  }
  getBoundingClientRect() {
    const { x, y, width, height } = this.rect;
    return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height };
  }
  focus(): void {
    if (!this.refusesFocus) this.document?.focus(this);
  }
}

/** A change a FakeMutationObserver hears, as a MutationRecord has it. */
export interface FakeRecord {
  readonly type: 'attributes' | 'childList';
  readonly target: FakeElement;
  readonly attributeName?: string;
  readonly oldValue?: string | null;
  readonly addedNodes?: ReadonlyArray<FakeElement | FakeText>;
  readonly removedNodes?: ReadonlyArray<FakeElement | FakeText>;
}

/** A MutationObserver over a FakeDocument: what it hears waits for the document's flush. */
export class FakeMutationObserver {
  queue: FakeRecord[] = [];
  filter: readonly string[] | null = null;
  document: FakeDocument | null = null;
  constructor(private readonly callback: (records: FakeRecord[], observer: unknown) => void) {}
  observe(target: FakeDocument, options: { attributeFilter?: string[] } = {}): void {
    this.document = target;
    this.filter = options.attributeFilter ?? null;
    target.observers.add(this);
  }
  disconnect(): void {
    this.document?.observers.delete(this);
    this.queue = [];
  }
  takeRecords(): FakeRecord[] {
    const taken = this.queue;
    this.queue = [];
    return taken;
  }
  hear(record: FakeRecord): void {
    if (record.type === 'attributes' && this.filter && !this.filter.includes(record.attributeName!))
      return;
    this.queue.push({ addedNodes: [], removedNodes: [], ...record });
  }
  deliver(): void {
    const records = this.takeRecords();
    if (records.length > 0) this.callback(records, this);
  }
}

/** A document over `root`, which knows the focused element and tells `onFocus` of each focus. */
export class FakeDocument {
  activeElement: FakeElement | null = null;
  readyState = 'complete';
  onFocus: (element: FakeElement) => void = () => {};
  readonly observers = new Set<FakeMutationObserver>();
  constructor(readonly root: FakeElement) {
    for (const element of this.all()) element.document = this;
  }
  /** An element added to the document, and what's inside it, are the document's. */
  adopt(element: FakeElement): void {
    element.document = this;
    element.children.forEach((child) => this.adopt(child));
  }
  changed(record: FakeRecord): void {
    for (const observer of this.observers) observer.hear(record);
  }
  /** Gives each observer what it heard, as a microtask would, until nothing more is heard. */
  flush(): void {
    for (let round = 0; round < 1000; round += 1) {
      const pending = [...this.observers].filter((observer) => observer.queue.length > 0);
      if (pending.length === 0) return;
      for (const observer of pending) observer.deliver();
    }
    throw new Error('the observers never settled');
  }
  all(): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (element: FakeElement) => {
      out.push(element);
      element.children.forEach(walk);
    };
    walk(this.root);
    return out;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.all().filter((element) => element.isConnected && element.matches(selector));
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  focus(element: FakeElement): void {
    this.activeElement = element;
    this.onFocus(element);
  }
}

/** `<tag attributes>children</tag>`, briefly. */
export const el = (
  tag: string,
  attributes: Record<string, string> = {},
  ...children: (FakeElement | string)[]
): FakeElement => new FakeElement(tag, attributes).append(...children);
