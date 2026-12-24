import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { BOXES_PER_SECOND, envelope, type PreviewDrop } from './protocol';
import { openStudioChannel, type StudioChannelEvents } from './studio-channel';

// Studio's half of the preview channel (#7, Slice 3), against a stand-in
// window and frame: it takes `hello` from the frame's own window with its
// current nonce and nothing else, answers with a port, reads the port, and
// after a load whose document isn't the one holding the port, closes it and
// sends nothing until that document's hello. Every drop has no side effect
// and is counted, on the channel and through the test hook.

const NONCE = 'NnNnNnNnNnNnNnNnNnNnNn';
const OTHER_NONCE = 'OoOoOoOoOoOoOoOoOoOoOo';
const DOC_A = 'AaAaAaAaAaAaAaAaAaAaAa';
const DOC_B = 'BbBbBbBbBbBbBbBbBbBbBb';
const DOC_C = 'CcCcCcCcCcCcCcCcCcCcCc';

type Listener = (event: unknown) => void;

/** A window that holds listeners and delivers what a test posts to it. */
class FakeWindow {
  readonly listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string, event: unknown = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

/** The frame's window as Studio sees it: what Studio posts it. */
class FakeFrameWindow {
  readonly posted: Array<{
    readonly message: unknown;
    readonly targetOrigin: string;
    readonly ports: MessagePort[];
  }> = [];
  postMessage(message: unknown, targetOrigin: string, transfer: MessagePort[] = []) {
    this.posted.push({ message, targetOrigin, ports: transfer });
  }
}

interface Calls {
  readonly ready: unknown[];
  readonly status: unknown[];
  readonly link: unknown[];
  readonly rect: unknown[];
  readonly navigated: unknown[];
  readonly scrolled: unknown[];
  readonly connection: boolean[];
}

/**
 * A channel to a stand-in frame, with every callback recorded and the drop
 * hook set. With `frameOrigin`, the frame has an origin of its own, as an
 * owner frame on the preview origin does, and its messages come from it.
 */
function setup(
  t: TestContext,
  clock = { now: 0 },
  frameOrigin?: string,
  extra: StudioChannelEvents = {},
) {
  const host = new FakeWindow();
  const iframe = Object.assign(new FakeWindow(), {
    ownerDocument: { defaultView: host },
    contentWindow: new FakeFrameWindow(),
  });
  const calls: Calls = {
    ready: [],
    status: [],
    link: [],
    rect: [],
    navigated: [],
    scrolled: [],
    connection: [],
  };
  const on: StudioChannelEvents = {
    ready: (payload) => calls.ready.push(payload),
    status: (payload) => calls.status.push(payload),
    link: (payload) => calls.link.push(payload),
    rect: (payload) => calls.rect.push(payload),
    navigated: (payload) => calls.navigated.push(payload),
    scrolled: (payload) => calls.scrolled.push(payload),
    connection: (connected) => calls.connection.push(connected),
    ...extra,
  };
  const drops: PreviewDrop[] = [];
  globalThis.__kgnPreviewDrop = (drop) => drops.push(drop);
  const channel = openStudioChannel({
    iframe: iframe as unknown as HTMLIFrameElement,
    nonce: NONCE,
    on,
    now: () => clock.now,
    ...(frameOrigin === undefined ? {} : { frameOrigin }),
  });
  const ports: MessagePort[] = [];
  t.after(() => {
    channel.close();
    for (const port of ports) port.close();
    globalThis.__kgnPreviewDrop = undefined;
  });
  /** The frame's window posts `data` to Studio's, from `origin`. */
  const fromFrame = (
    data: unknown,
    source: unknown = iframe.contentWindow,
    origin = frameOrigin ?? 'null',
  ) => host.fire('message', { data, source, origin, ports: [] });
  const hello = (nonce = NONCE, instance = DOC_A) =>
    fromFrame(envelope('hello', { nonce, instance }, 1));
  /** The port Studio's last connect carried, the frame's end. */
  const lastPort = () => {
    const last = iframe.contentWindow.posted.at(-1);
    const port = last?.ports[0];
    if (port) ports.push(port);
    return port;
  };
  return { host, iframe, channel, calls, drops, fromFrame, hello, lastPort };
}

test("Studio takes hello only from its frame's own window with the frame's current nonce, and answers connect with a port (#7, Slice 3)", async (t) => {
  const { iframe, channel, calls, drops, fromFrame, hello } = setup(t);
  // Another window, the Studio page itself, and no window at all.
  for (const source of [new FakeFrameWindow(), {}, null]) {
    fromFrame(envelope('hello', { nonce: NONCE, instance: DOC_A }, 1), source);
  }
  hello(OTHER_NONCE);
  fromFrame(envelope('hello', { nonce: NONCE, instance: DOC_A }, 1), iframe.contentWindow);
  assert.equal(channel.connected, true);
  assert.deepEqual(
    { ...channel.dropped },
    {
      source: 3,
      origin: 0,
      nonce: 1,
      envelope: 0,
      version: 0,
      type: 0,
      size: 0,
      payload: 0,
      state: 0,
      rate: 0,
    },
  );
  assert.deepEqual(
    drops.map(({ reason }) => reason),
    ['source', 'source', 'source', 'nonce'],
  );
  // Nothing went to the frame but the one connect, to any origin since the
  // frame's is opaque, with one port.
  const { posted } = iframe.contentWindow;
  assert.equal(posted.length, 1);
  assert.equal(posted[0]!.targetOrigin, '*');
  assert.deepEqual(posted[0]!.message, envelope('connect', {}, 1));
  assert.equal(posted[0]!.ports.length, 1);
  assert.deepEqual(calls.connection, [true]);
  for (const port of posted[0]!.ports) port.close();
  // The same document's hello again, as it says it on its schedule: it has
  // its answer, so nothing changes.
  hello(NONCE, DOC_A);
  assert.equal(iframe.contentWindow.posted.length, 1);
  assert.deepEqual(calls.connection, [true]);
  // Another document's: a new port in place of the old one.
  hello(NONCE, DOC_B);
  assert.equal(iframe.contentWindow.posted.length, 2);
  assert.deepEqual(calls.connection, [true, false, true]);
  for (const port of iframe.contentWindow.posted.at(-1)!.ports) port.close();
  await tick();
});

test('a frame with an origin of its own, an owner frame on the preview origin, has its hello taken only from that origin and its connect sent to it alone (#7, Slice 4)', async (t) => {
  const PREVIEW = 'https://preview.rowan.test';
  const { iframe, channel, drops, fromFrame } = setup(t, { now: 0 }, PREVIEW);
  const hello = envelope('hello', { nonce: NONCE, instance: DOC_A }, 1);
  // An opaque document in the frame, the Studio origin, and another site:
  // the right window and nonce, but not the frame's origin.
  for (const origin of ['null', 'https://rowan.test', 'https://evil.test']) {
    fromFrame(hello, iframe.contentWindow, origin);
  }
  assert.equal(channel.connected, false);
  assert.deepEqual(
    drops.map(({ reason }) => reason),
    ['origin', 'origin', 'origin'],
  );
  fromFrame(hello);
  assert.equal(channel.connected, true);
  const { posted } = iframe.contentWindow;
  assert.equal(posted.length, 1);
  assert.equal(posted[0]!.targetOrigin, PREVIEW);
  for (const port of posted[0]!.ports) port.close();
  await tick();
});

test("Studio drops a handshake that isn't one: another protocol, version, or type, oversized, or invalid, with no connect (#7, Slice 3)", async (t) => {
  const { iframe, channel, calls, fromFrame } = setup(t);
  const hello = envelope('hello', { nonce: NONCE, instance: DOC_A }, 1);
  fromFrame({ ...hello, protocol: 'other' });
  fromFrame('hello');
  fromFrame({ ...hello, version: 2 });
  fromFrame({ ...hello, type: 'connect' });
  fromFrame({ ...hello, type: 'ready' });
  fromFrame({ ...hello, payload: { ...hello.payload, pad: 'x'.repeat(64 * 1024) } });
  fromFrame({ ...hello, payload: { nonce: NONCE } });
  fromFrame({ ...hello, payload: { nonce: NONCE, instance: 'not-a-token' } });
  assert.equal(channel.connected, false);
  assert.equal(iframe.contentWindow.posted.length, 0);
  assert.deepEqual(
    Object.entries(channel.dropped).filter(([, count]) => count > 0),
    [
      ['envelope', 2],
      ['version', 1],
      ['type', 2],
      ['size', 1],
      ['payload', 2],
    ],
  );
  // Another version with the frame's nonce says so, for Studio to show a
  // reload; nothing else does.
  assert.deepEqual(calls.status, [{ state: 'version_mismatch' }]);
  await tick();
});

test("another version shows version_mismatch only with the frame's current nonce or over the port, and once a load at most (#7, Slice 3)", async (t) => {
  const { iframe, channel, calls, fromFrame, hello, lastPort } = setup(t);
  const later = (nonce: unknown) => ({
    ...envelope('hello', { nonce, instance: DOC_A }, 1),
    version: 2,
  });
  // From the frame's window with another nonce, none, or one where hello
  // doesn't keep it: whatever sent it, there's nothing to show.
  fromFrame(later(OTHER_NONCE));
  fromFrame(later(undefined));
  fromFrame({ ...later(NONCE), payload: NONCE });
  fromFrame({ protocol: 'kgn-preview', version: 2, type: 'hello' });
  assert.deepEqual(calls.status, []);
  assert.equal(channel.dropped.version, 4);
  // With it, it shows, and only once until the frame loads again.
  fromFrame(later(NONCE));
  fromFrame(later(NONCE));
  assert.deepEqual(calls.status, [{ state: 'version_mismatch' }]);
  iframe.fire('load');
  fromFrame(later(NONCE));
  assert.equal(calls.status.length, 2);
  // Over the port, which only a hello with the nonce opened: the same.
  iframe.fire('load');
  hello(NONCE, DOC_B);
  const port = lastPort()!;
  port.postMessage({ ...envelope('ready', { renderedVersion: 1, route: '/' }, 1), version: 3 });
  port.postMessage({ ...envelope('ready', { renderedVersion: 1, route: '/' }, 2), version: 3 });
  await tick();
  await tick();
  const mismatch = { state: 'version_mismatch' };
  assert.deepEqual(calls.status, [mismatch, mismatch, mismatch]);
  assert.equal(channel.dropped.version, 9);
  assert.deepEqual(calls.ready, []);
  assert.equal(iframe.contentWindow.posted.length, 1, 'only the hello in this version opened one');
});

test("Studio reads the frame's messages over the port, drops what the protocol refuses with no callback, and takes at most 10 scrolled a second (#7, Slice 3)", async (t) => {
  const clock = { now: 1000 };
  const { channel, calls, hello, lastPort } = setup(t, clock);
  hello();
  const port = lastPort()!;
  let seq = 0;
  const post = (type: string, payload: unknown, extra: object = {}) =>
    port.postMessage({ ...envelope(type, payload, ++seq), ...extra });
  post('ready', { renderedVersion: 3, route: '/' });
  post('navigated', { route: '/work/a' });
  post('link', { href: 'mailto:a@example.test', kind: 'mailto' });
  post('rect', { anchor: 'contact', rect: { x: 0, y: 10, width: 300, height: 200 } });
  post('status', { state: 'render_failed', correlationId: 'abc123' });
  // Each refused: another version, a type the frame doesn't send, a Studio
  // type, oversized, an invalid payload, and a link to a script.
  post('ready', { renderedVersion: 3, route: '/' }, { version: 3 });
  post('hello', { nonce: NONCE, instance: DOC_A });
  post('navigate', { route: '/' });
  post('navigated', { route: '/', pad: 'x'.repeat(64 * 1024) });
  post('rect', { anchor: 'contact', rect: { x: 0, y: 0, width: -1, height: 1 } });
  post('link', { href: 'javascript:alert(1)', kind: 'external' });
  for (let i = 0; i < 15; i++) post('scrolled', { anchor: 'about', progress: i / 15 });
  await tick();
  await tick();
  assert.deepEqual(calls.ready, [{ renderedVersion: 3, route: '/' }]);
  assert.deepEqual(calls.navigated, [{ route: '/work/a' }]);
  assert.deepEqual(calls.link, [{ href: 'mailto:a@example.test', kind: 'mailto' }]);
  assert.equal(calls.rect.length, 1);
  assert.deepEqual(calls.status, [
    { state: 'render_failed', correlationId: 'abc123' },
    { state: 'version_mismatch' },
  ]);
  assert.equal(calls.scrolled.length, 10);
  assert.deepEqual(
    Object.entries(channel.dropped).filter(([, count]) => count > 0),
    [
      ['version', 1],
      ['type', 2],
      ['size', 1],
      ['payload', 2],
      ['rate', 5],
    ],
  );
  // A second later, scrolled goes through again.
  clock.now += 1000;
  post('scrolled', { anchor: 'about', progress: 1 });
  await tick();
  assert.equal(calls.scrolled.length, 11);
});

test("Studio reads the frame's URL fragment, none or an id's, and drops one that names no id", async (t) => {
  const fragments: unknown[] = [];
  const { channel, hello, lastPort } = setup(t, { now: 0 }, undefined, {
    fragment: (payload) => fragments.push(payload),
  });
  hello();
  const port = lastPort()!;
  let seq = 0;
  for (const hash of ['#pr--files', '', '#pr files', 'pr--files', '#?x=1']) {
    port.postMessage(envelope('fragment', { hash }, ++seq));
  }
  await tick();
  await tick();
  assert.deepEqual(fragments, [{ hash: '#pr--files' }, { hash: '' }]);
  assert.equal(channel.dropped.payload, 3);
});

test('Studio takes at most 10 navigated a second, as it does scrolled, so a linked pair passes no more on (#7)', async (t) => {
  const clock = { now: 1000 };
  const { channel, calls, hello, lastPort } = setup(t, clock);
  hello();
  const port = lastPort()!;
  let seq = 0;
  for (let i = 0; i < 14; i++) {
    port.postMessage(envelope('navigated', { route: `/view-${i}` }, ++seq));
  }
  await tick();
  await tick();
  assert.equal(calls.navigated.length, 10);
  assert.equal(channel.dropped.rate, 4);
  // Its own count: a scrolled still goes through.
  port.postMessage(envelope('scrolled', { anchor: 'about', progress: 0 }, ++seq));
  // A second later, navigated goes through again.
  clock.now += 1000;
  port.postMessage(envelope('navigated', { route: '/' }, ++seq));
  await tick();
  assert.equal(calls.scrolled.length, 1);
  assert.equal(calls.navigated.length, 11);
});

test('Studio sends a frame only what the protocol takes, and nothing before a handshake (#7, Slice 3)', async (t) => {
  const { channel, hello, lastPort } = setup(t);
  assert.equal(channel.send('lifecycle', { state: 'visible', focused: true }), false);
  hello();
  const port = lastPort()!;
  const received: unknown[] = [];
  port.onmessage = (event) => received.push(event.data);
  assert.equal(channel.send('lifecycle', { state: 'visible', focused: true }), true);
  assert.equal(channel.send('scroll-to', { anchor: 'contact', progress: 0.5, seq: 3 }), true);
  assert.throws(
    () => channel.send('navigate', { route: '/../studio' }),
    /refuses this navigate message \(payload\)/,
  );
  assert.throws(() =>
    channel.send('lifecycle', { state: 'visible', focused: true, extra: 1 } as never),
  );
  await tick();
  assert.deepEqual(received, [
    envelope('lifecycle', { state: 'visible', focused: true }, 2),
    envelope('scroll-to', { anchor: 'contact', progress: 0.5, seq: 3 }, 3),
  ]);
});

test('every load of the frame closes the port, whoever started it, and Studio sends nothing until a hello after it, whichever comes first (#7, Slice 3)', async (t) => {
  const { iframe, channel, calls, hello, lastPort } = setup(t);
  // The first document: its load, then its hello.
  iframe.fire('load');
  hello(NONCE, DOC_A);
  assert.equal(channel.connected, true);
  const first = lastPort()!;
  // A navigation: the next document's load comes first. The port closes,
  // and nothing goes out until the new document's hello.
  iframe.fire('load');
  assert.equal(channel.connected, false);
  assert.equal(channel.send('lifecycle', { state: 'visible', focused: false }), false);
  hello(NONCE, DOC_B);
  assert.equal(channel.connected, true);
  const second = lastPort()!;
  assert.notEqual(second, first);
  // The old port is closed: the old document's messages reach nothing.
  first.postMessage(envelope('ready', { renderedVersion: null, route: '/' }, 1));
  await tick();
  assert.deepEqual(calls.ready, []);
  // A reload whose hello comes before its own load: the load closes that
  // port too, and the document's next hello opens another.
  hello(NONCE, DOC_C);
  const early = lastPort()!;
  iframe.fire('load');
  assert.equal(channel.connected, false);
  early.postMessage(envelope('ready', { renderedVersion: null, route: '/' }, 1));
  await tick();
  assert.deepEqual(calls.ready, []);
  hello(NONCE, DOC_C);
  assert.equal(channel.connected, true);
  const third = lastPort()!;
  third.postMessage(envelope('ready', { renderedVersion: null, route: '/' }, 1));
  await tick();
  assert.deepEqual(calls.ready, [{ renderedVersion: null, route: '/' }]);
  assert.deepEqual(calls.connection, [true, false, true, false, true, false, true]);
});

test("a document that says hello under two ids can't keep a port open across the next load (#7, Slice 3)", async (t) => {
  const { iframe, channel, calls, hello, lastPort } = setup(t);
  iframe.fire('load');
  hello(NONCE, DOC_A);
  lastPort();
  // The same document again under another id: the port moves to that id.
  hello(NONCE, DOC_B);
  const kept = lastPort()!;
  assert.equal(channel.connected, true);
  // The frame loads another document: whatever said hello, the port closes.
  iframe.fire('load');
  assert.equal(channel.connected, false);
  assert.equal(channel.send('lifecycle', { state: 'visible', focused: false }), false);
  kept.postMessage(envelope('ready', { renderedVersion: null, route: '/' }, 1));
  await tick();
  assert.deepEqual(calls.ready, []);
  assert.deepEqual(calls.connection, [true, false, true, false]);
});

test('reset takes the new nonce and closes the channel until the frame says hello with it (#7, Slice 3)', async (t) => {
  const { iframe, channel, hello, lastPort } = setup(t);
  hello(NONCE, DOC_A);
  lastPort();
  channel.reset(OTHER_NONCE);
  assert.equal(channel.connected, false);
  hello(NONCE, DOC_B);
  assert.equal(channel.connected, false);
  assert.equal(channel.dropped.nonce, 1);
  iframe.fire('load');
  hello(OTHER_NONCE, DOC_B);
  assert.equal(channel.connected, true);
  lastPort();
  channel.close();
  assert.equal(channel.connected, false);
  hello(OTHER_NONCE, DOC_A);
  assert.equal(iframe.contentWindow.posted.length, 2, 'a closed channel answers nothing');
  await tick();
});

test("Studio sends a frame's motion only over the port its own frame's hello opened, at the frame's origin, and refuses a motion of another shape (kgn-e/compare-perf)", async (t) => {
  const PREVIEW = 'https://preview.rowan.test';
  const { iframe, channel, drops, fromFrame, lastPort } = setup(t, { now: 0 }, PREVIEW);
  const hello = envelope('hello', { nonce: NONCE, instance: DOC_A }, 1);
  // Before any hello, and after hellos from another window or another origin, nothing goes.
  assert.equal(channel.send('motion', { motion: 'full' }), false);
  for (const source of [new FakeFrameWindow(), {}, null]) fromFrame(hello, source);
  for (const origin of ['null', 'https://rowan.test', 'https://evil.test']) {
    fromFrame(hello, iframe.contentWindow, origin);
  }
  assert.equal(channel.connected, false);
  assert.equal(channel.send('motion', { motion: 'full' }), false);
  assert.deepEqual(
    drops.map(({ reason }) => reason),
    ['source', 'source', 'source', 'origin', 'origin', 'origin'],
  );
  assert.equal(iframe.contentWindow.posted.length, 0, 'no connect, so no port');
  // The frame's own window at its origin: the port, and the motion over it alone.
  fromFrame(hello);
  const port = lastPort()!;
  const received: unknown[] = [];
  port.onmessage = (event) => received.push(event.data);
  assert.equal(channel.send('motion', { motion: 'full' }), true);
  for (const bad of [{ motion: 'fast' }, { motion: 'system' }, { motion: 'full', extra: 1 }]) {
    assert.throws(() => channel.send('motion', bad as never), /refuses this motion message/);
  }
  await tick();
  assert.deepEqual(received, [envelope('motion', { motion: 'full' }, 2)]);
});

test('Studio takes picked and focused as they come, and at most BOXES_PER_SECOND box a second (Studio v1.1, §5.4.2)', async (t) => {
  const clock = { now: 1000 };
  const picked: unknown[] = [];
  const focused: unknown[] = [];
  const boxes: unknown[] = [];
  const { channel, hello, lastPort } = setup(t, clock, undefined, {
    picked: (payload) => picked.push(payload),
    focused: (payload) => focused.push(payload),
    box: (payload) => boxes.push(payload),
  });
  hello();
  const port = lastPort()!;
  let seq = 0;
  const target = { field: 'identity.name', section: 'about' };
  const rect = { x: 0, y: 0, width: 10, height: 10 };
  port.postMessage(envelope('picked', { target, rect, text: 'Rowan', via: 'pointer' }, ++seq));
  port.postMessage(envelope('focused', { target, rect }, ++seq));
  for (let i = 0; i < 14; i++) port.postMessage(envelope('box', { target, rect }, ++seq));
  port.postMessage(envelope('picked', { target: {}, rect, text: 'x', via: 'pointer' }, ++seq));
  await tick();
  await tick();
  assert.equal(picked.length, 1);
  assert.equal(focused.length, 1);
  assert.equal(boxes.length, BOXES_PER_SECOND);
  assert.equal(channel.dropped.rate, 14 - BOXES_PER_SECOND);
  assert.equal(channel.dropped.payload, 1);
  clock.now += 1000;
  port.postMessage(envelope('box', { target, rect: null }, ++seq));
  await tick();
  assert.equal(boxes.length, BOXES_PER_SECOND + 1);
});
