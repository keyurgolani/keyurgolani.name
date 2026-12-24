import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  announcement,
  createEditLink,
  createSwitchGate,
  EditOutline,
  reloadFragment,
  SWITCHES_PER_SECOND,
  type EditBridge,
  type FramePick,
  type StageBox,
} from './preview-surface';

// What a preview surface's live region says (#7, Slice 4): every phase on
// /studio/preview, and in the Appearance view's split, where each pick loads
// the frame again, only what went wrong (owner direction, 2026-10-25). And
// the gate its in-place switches go through, at most about 6 a second.

test("the full-window preview's surface says every phase, with its name when there are two", () => {
  assert.equal(announcement('Preview', 'loading', 'all'), 'Loading the preview.');
  assert.equal(announcement('Preview', 'ready', 'all'), 'Preview ready.');
  assert.equal(announcement('Second preview', 'ready', 'all'), 'Second preview: Preview ready.');
});

test("the split's surface keeps loading and ready quiet, and says each problem", () => {
  assert.equal(announcement('Preview', 'loading', 'problems'), '');
  assert.equal(announcement('Preview', 'ready', 'problems'), '');
  assert.equal(announcement('Preview', 'failed', 'problems'), 'Preview did not load.');
  assert.equal(
    announcement('Preview', 'blocked', 'problems'),
    "This version can't be previewed yet.",
  );
  assert.equal(announcement('Preview', 'outdated', 'problems'), 'This preview is out of date.');
  assert.equal(announcement('Preview', 'expired', 'problems'), 'Preview expired.');
});

test('a run of switches goes at most SWITCHES_PER_SECOND a second, about 6, and the latest one always goes', () => {
  let now = 0;
  type Timer = { at: number; run: () => void };
  const timers: Timer[] = [];
  const sent: number[] = [];
  let latest = 0;
  const gate = createSwitchGate(() => sent.push(latest), {
    now: () => now,
    setTimer: (run, ms) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      const at = timers.indexOf(timer as Timer);
      if (at >= 0) timers.splice(at, 1);
    },
  });
  const fireDue = () => {
    for (const due of timers.filter((each) => each.at <= now)) {
      timers.splice(timers.indexOf(due), 1);
      due.run();
    }
  };
  // A pick every 20ms for a second: an arrow key held down a picker.
  for (let step = 1; step <= 50; step += 1) {
    now = step * 20;
    fireDue();
    latest = step;
    gate.request();
  }
  now += 1000;
  fireDue();
  assert.ok(SWITCHES_PER_SECOND <= 6, 'the photosensitivity ceiling');
  // A second of picks, and the wait after it: 6 a second, and the last one.
  assert.ok(sent.length <= 8, `${sent.length} switches in a second`);
  assert.ok(sent.length >= 6, `${sent.length} switches: the gate still lets them go`);
  assert.equal(sent.at(-1), 50, 'the latest pick goes');
  for (let index = 1; index < sent.length; index += 1) {
    assert.ok(sent[index]! > sent[index - 1]!, 'in order, none twice');
  }
});

const TARGET = { field: 'links[0].label', item: 'links[0]', section: 'about' } as const;
const RECT = { x: 100, y: 200, width: 40, height: 10 };

function linked(on = true) {
  const sent: Array<[string, unknown]> = [];
  const picks: FramePick[] = [];
  const focuses: FramePick[] = [];
  const outlines: Array<StageBox | null> = [];
  const boxes: Array<StageBox | null> = [];
  let edit: EditBridge | undefined = {
    on,
    label: 'Label · Mail',
    onPick: (pick) => picks.push(pick),
    onFocused: (pick) => focuses.push(pick),
    onBox: (box) => boxes.push(box),
  };
  const link = createEditLink({
    send: (type, payload) => {
      sent.push([type, payload]);
      return true;
    },
    bridge: () => edit,
    place: () => ({ scale: 0.5, x: 10, y: 20 }),
    outline: (box) => outlines.push(box),
  });
  return {
    link,
    sent,
    picks,
    focuses,
    outlines,
    boxes,
    set: (next: EditBridge | undefined) => {
      edit = next;
    },
  };
}

test('the surface sends edit as edit.on changes and again after every ready, and nothing with no bridge (Studio v1.1, §5.4.2)', () => {
  const { link, sent, set } = linked();
  link.setOn(true);
  link.ready();
  link.setOn(false);
  link.ready();
  assert.deepEqual(sent, [
    ['edit', { on: true }],
    ['edit', { on: true }],
    ['edit', { on: false }],
    ['track', { target: null }],
    ['edit', { on: true }],
  ]);
  set(undefined);
  sent.length = 0;
  link.setOn(true);
  link.ready();
  assert.deepEqual(sent, [], 'Look, Compare and /studio/preview send nothing new');
});

test("a pick and a focus reach the bridge in the stage's coordinates: the frame's box scaled, plus the frame's offset", () => {
  const { link, picks, focuses } = linked();
  link.picked({ target: TARGET, rect: RECT, text: 'Mail', via: 'pointer' });
  link.focused({ target: TARGET, rect: RECT });
  const box = { x: 60, y: 120, width: 20, height: 5 };
  assert.deepEqual(picks, [{ target: TARGET, box, text: 'Mail', via: 'pointer' }]);
  assert.deepEqual(focuses, [{ target: TARGET, box, text: '', via: 'keyboard' }]);
  // A derived field's pick says so (the fix-pass check's N1).
  link.picked({ target: TARGET, rect: RECT, text: 'Mail', via: 'pointer', derived: true });
  assert.deepEqual(picks.at(-1), {
    target: TARGET,
    box,
    text: 'Mail',
    via: 'pointer',
    derived: true,
  });
  const off = linked(false);
  off.link.picked({ target: TARGET, rect: RECT, text: 'Mail', via: 'pointer' });
  assert.deepEqual(off.picks, [], 'out of edit mode a pick is nobody’s');
});

test("track follows the tracked piece's box with the outline, rect null drops it, another piece's box moves nothing, and a load drops it and tracks again", () => {
  const { link, sent, outlines } = linked();
  assert.equal(link.track(TARGET), true);
  assert.deepEqual(sent.at(-1), ['track', { target: TARGET }]);
  link.box({ target: TARGET, rect: RECT });
  link.box({ target: { field: 'identity.name' }, rect: RECT });
  assert.deepEqual(outlines, [{ x: 60, y: 120, width: 20, height: 5 }]);
  link.ready();
  assert.deepEqual(outlines.at(-1), null, 'a load drops the outline');
  assert.deepEqual(sent.slice(-2), [
    ['edit', { on: true }],
    ['track', { target: TARGET }],
  ]);
  link.box({ target: TARGET, rect: null });
  assert.deepEqual(outlines.at(-1), null);
  link.box({ target: TARGET, rect: RECT });
  assert.equal(outlines.at(-1), null, 'gone, it is tracked no more');
  link.track(null);
  assert.deepEqual(sent.at(-1), ['track', { target: null }]);
  assert.equal(link.focus(TARGET), true);
  assert.deepEqual(sent.at(-1), ['focus', { target: TARGET }]);
});

test("a box for another copy of the tracked address moves nothing: after a reload, the outline and the editor wait for the copy picked (the fix-pass check's N1)", () => {
  const { link, outlines, boxes } = linked();
  const head = { field: 'sections[contact].title', section: 'contact', nth: 1 };
  link.track(head);
  link.ready();
  link.box({ target: { field: 'sections[contact].title', section: 'contact' }, rect: RECT });
  assert.deepEqual(boxes, [], 'the first copy, which the new document fell back to');
  assert.deepEqual(outlines, [null], 'the load dropped the outline, and nothing drew it again');
  link.box({ target: head, rect: RECT });
  assert.deepEqual(boxes, [{ x: 60, y: 120, width: 20, height: 5 }]);
});

test("the tracked piece's box reaches the bridge too, so a desktop editor goes with its piece (the review's M3)", () => {
  const { link, boxes } = linked();
  link.track(TARGET);
  link.box({ target: TARGET, rect: RECT });
  link.box({ target: { field: 'identity.name' }, rect: RECT });
  link.box({ target: TARGET, rect: null });
  assert.deepEqual(boxes, [{ x: 60, y: 120, width: 20, height: 5 }, null]);
});

test("the tracked piece's outline carries its label as its tag, in the stage's coordinates", () => {
  assert.equal(
    renderToStaticMarkup(
      <EditOutline box={{ x: 60, y: 120, width: 20, height: 5 }} label="Tagline" />,
    ),
    '<div class="preview-surface__focus preview-surface__focus--edit" aria-hidden="true" data-testid="preview-edit-outline" style="inset-inline-start:60px;inset-block-start:120px;inline-size:20px;block-size:5px"><span class="preview-surface__tag">Tagline</span></div>',
  );
  // At the stage's top, the tag goes below the piece; with no label, there's none.
  const top = renderToStaticMarkup(
    <EditOutline box={{ x: 0, y: 0, width: 1, height: 1 }} label={null} />,
  );
  assert.equal(top.includes('preview-surface__tag'), false);
  assert.ok(top.includes('data-tag="below"'), top);
});

test("show resolves with the frame's shown, and false on a timeout or a load meanwhile (the owner's Show at once)", async () => {
  const sent: Array<[string, unknown]> = [];
  const link = createEditLink({
    send: (type, payload) => {
      sent.push([type, payload]);
      return true;
    },
    bridge: () => ({ on: true, label: null, onPick: () => {}, onFocused: () => {} }),
    place: () => ({ scale: 1, x: 0, y: 0 }),
    outline: () => {},
    showTimeout: 30,
  });
  const change = { field: 'identity.tagline', was: 'Maps', text: 'Charts' };
  const answered = link.show(change);
  assert.deepEqual(sent.at(-1), ['show', change]);
  link.shown({ field: 'identity.tagline', ok: true });
  assert.equal(await answered, true);
  const refused = link.show(change);
  link.shown({ field: 'identity.tagline', ok: false });
  assert.equal(await refused, false);
  // No answer within the timeout, or a load before one: false.
  assert.equal(await link.show(change), false);
  const loading = link.show(change);
  link.ready();
  assert.equal(await loading, false);
  // An answer for another field answers nothing here.
  const other = link.show(change);
  link.shown({ field: 'identity.name', ok: true });
  assert.equal(await other, false);
});

test("a load Studio starts keeps the fragment the frame sent last, only while it shows the grant's home page, and never one the protocol refuses", () => {
  // The first load: no page shown yet.
  assert.equal(reloadFragment({ route: null, fragment: '' }), '');
  // A save on Pull Request's Files changed tab, which the fragment picks.
  assert.equal(reloadFragment({ route: '/', fragment: '#pr--files' }), '#pr--files');
  // The home page with none.
  assert.equal(reloadFragment({ route: '/', fragment: '' }), '');
  // Another page: the load is the home page, and Studio takes the frame back to the route alone.
  assert.equal(reloadFragment({ route: '/work/atlas', fragment: '#pr--files' }), '');
  // Nothing but an id's characters, so no path, query, or second fragment rides along.
  for (const fragment of [
    'pr--files',
    '#',
    '#a/b',
    '#a?b',
    '#nonce=x',
    '#a#b',
    `#${'a'.repeat(129)}`,
  ]) {
    assert.equal(reloadFragment({ route: '/', fragment }), '', fragment);
  }
});
