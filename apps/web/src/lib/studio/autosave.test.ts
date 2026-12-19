import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAutosave,
  PICK_PAUSE_MS,
  saveStateWords,
  shownSaveState,
  TEXT_PAUSE_MS,
  type SaveState,
} from './autosave';

// Autosave (Studio v1.1, §5.4.4): every committed change saves the draft, coalesced so typing
// never writes on every keystroke, one write at a time, and the save state says where it stands.

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Timers this test moves by hand. */
function clock() {
  let now = 0;
  let next = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    timers: {
      set(fn: () => void, ms: number): unknown {
        next += 1;
        due.set(next, { at: now + ms, fn });
        return next;
      },
      clear(handle: unknown) {
        due.delete(handle as number);
      },
    },
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const first = [...due.entries()]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!first) break;
        now = first[1].at;
        due.delete(first[0]);
        first[1].fn();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

/** A run the test resolves by hand, and every state the autosave reported. */
function harness(
  result: () => { ok: true; version: number } | { ok: false; reason: string } | null,
) {
  const time = clock();
  const states: SaveState[] = [];
  const held: (() => void)[] = [];
  let runs = 0;
  let hold = false;
  const autosave = createAutosave({
    run: () => {
      runs += 1;
      if (!hold) return Promise.resolve(result());
      return new Promise((resolve) => held.push(() => resolve(result())));
    },
    onState: (state) => states.push(state),
    timers: time.timers,
  });
  return {
    autosave,
    time,
    states,
    runs: () => runs,
    holdRuns: (on: boolean) => {
      hold = on;
    },
    release: async () => {
      held.splice(0).forEach((go) => go());
      await settle();
      await settle();
    },
  };
}

test('picks coalesce over 400 ms and text over 1500 ms into one run', async () => {
  assert.equal(PICK_PAUSE_MS, 400);
  assert.equal(TEXT_PAUSE_MS, 1500);
  const picks = harness(() => ({ ok: true, version: 2 }));
  for (let i = 0; i < 5; i++) {
    picks.autosave.schedule('pick');
    await picks.time.advance(100);
  }
  assert.equal(picks.runs(), 0, 'still inside the pause');
  await picks.time.advance(299);
  assert.equal(picks.runs(), 0);
  await picks.time.advance(1);
  assert.equal(picks.runs(), 1, 'one run, 400 ms after the last pick');
  assert.deepEqual(picks.states.at(-1), { kind: 'saved', version: 2 });

  const text = harness(() => ({ ok: true, version: 3 }));
  text.autosave.schedule('text');
  await text.time.advance(1499);
  assert.equal(text.runs(), 0);
  await text.time.advance(1);
  assert.equal(text.runs(), 1);
  // A pick while text waits runs on the pick's shorter pause.
  text.autosave.schedule('text');
  await text.time.advance(100);
  text.autosave.schedule('pick');
  await text.time.advance(400);
  assert.equal(text.runs(), 2);
});

test('a schedule during a run queues exactly one follow-up run, a pause after it settles', async () => {
  const h = harness(() => ({ ok: true, version: 5 }));
  h.holdRuns(true);
  h.autosave.schedule('pick');
  await h.time.advance(400);
  assert.equal(h.runs(), 1);
  assert.deepEqual(h.states.at(-1), { kind: 'saving' });
  for (let i = 0; i < 3; i++) {
    h.autosave.schedule('pick');
    await h.time.advance(500);
  }
  assert.equal(h.runs(), 1, 'never two writes at once');
  h.holdRuns(false);
  await h.release();
  await h.time.advance(399);
  assert.equal(h.runs(), 1, 'the follow-up waits a pick pause, so the page takes in the first');
  await h.time.advance(1);
  assert.equal(h.runs(), 2, 'one follow-up for the three');
  await h.time.advance(5000);
  assert.equal(h.runs(), 2);
});

test('flush runs at once and cancels the pause; cancel drops a pending run', async () => {
  const h = harness(() => ({ ok: true, version: 9 }));
  h.autosave.schedule('text');
  await h.autosave.flush();
  assert.equal(h.runs(), 1);
  await h.time.advance(2000);
  assert.equal(h.runs(), 1, 'the pause was cancelled');
  h.autosave.schedule('pick');
  h.autosave.cancel();
  await h.time.advance(2000);
  assert.equal(h.runs(), 1, 'cancelled');
});

test('flush during a pending pause runs once, and a flush with nothing pending runs nothing', async () => {
  const h = harness(() => ({ ok: true, version: 4 }));
  await h.autosave.flush();
  assert.equal(h.runs(), 0, 'nothing pending');
  h.autosave.schedule('pick');
  await h.autosave.flush();
  await h.autosave.flush();
  assert.equal(h.runs(), 1);
});

test('a failed run reports why, and retry runs again', async () => {
  let fail = true;
  const h = harness(() =>
    fail ? { ok: false, reason: 'the store refused it' } : { ok: true, version: 6 },
  );
  h.autosave.schedule('pick');
  await h.time.advance(400);
  assert.deepEqual(h.states.at(-1), { kind: 'failed', reason: 'the store refused it' });
  fail = false;
  h.autosave.retry();
  await h.time.advance(0);
  assert.equal(h.runs(), 2);
  assert.deepEqual(h.states.at(-1), { kind: 'saved', version: 6 });
});

test('the save state reads Saving…, Draft saved, Not saved · Retry, and announces each save once and a failure assertively', () => {
  assert.deepEqual(saveStateWords({ kind: 'saving' }), {
    text: 'Saving…',
    label: 'Saving the draft',
    announce: null,
    assertive: false,
  });
  assert.deepEqual(saveStateWords({ kind: 'saved', version: 7 }), {
    text: 'Draft saved',
    label: 'Draft saved, version 7',
    announce: 'Draft saved, version 7.',
    assertive: false,
  });
  assert.deepEqual(saveStateWords({ kind: 'failed', reason: 'version 8 was saved first' }), {
    text: 'Not saved · Retry',
    label: 'Not saved: version 8 was saved first. Retry',
    announce: 'Not saved: version 8 was saved first.',
    assertive: true,
  });
  assert.equal(saveStateWords({ kind: 'pending' }).text, 'Saving…');
  assert.equal(saveStateWords({ kind: 'pending' }).announce, null);
  assert.equal(saveStateWords({ kind: 'idle' }).text, '');
});

test('a run with nothing to write goes back to idle and announces nothing', async () => {
  const h = harness(() => null);
  h.autosave.schedule('pick');
  await h.time.advance(400);
  assert.equal(h.runs(), 1);
  assert.deepEqual(h.states.at(-1), { kind: 'idle' });
  assert.equal(saveStateWords({ kind: 'idle' }).announce, null);
});

test('a flush after a failed run runs again, as Publish and Sign out ask before they go', async () => {
  let fail = true;
  const h = harness(() =>
    fail ? { ok: false, reason: 'the store refused it' } : { ok: true, version: 7 },
  );
  h.autosave.schedule('pick');
  await h.time.advance(400);
  assert.deepEqual(h.states.at(-1), { kind: 'failed', reason: 'the store refused it' });
  await h.autosave.flush();
  assert.equal(h.runs(), 2, 'what failed is still unsaved, so the flush tries it again');
  fail = false;
  await h.autosave.flush();
  assert.equal(h.runs(), 3);
  assert.deepEqual(h.states.at(-1), { kind: 'saved', version: 7 });
  await h.autosave.flush();
  assert.equal(h.runs(), 3, 'once it saved, a flush has nothing to run');
});

test('the save state shown follows what is unsaved, not only the last run', () => {
  const idle: SaveState = { kind: 'idle' };
  const failed: SaveState = { kind: 'failed', reason: 'the store refused it' };
  // Nothing unsaved: the draft's version, whatever the last run said (a save elsewhere, as Keep
  // my changes, or another tab's draft that replaced the pick).
  assert.deepEqual(shownSaveState({ state: failed, unsaved: false, version: 9, held: null }), {
    kind: 'saved',
    version: 9,
  });
  assert.deepEqual(
    shownSaveState({ state: idle, unsaved: false, version: null, held: null }),
    idle,
  );
  // Unsaved, nothing failed: on its way (text this browser kept, restored, before its save runs).
  assert.deepEqual(shownSaveState({ state: idle, unsaved: true, version: 9, held: null }), {
    kind: 'pending',
  });
  // Unsaved after a failure: the failure, until a save goes through.
  assert.deepEqual(
    shownSaveState({ state: failed, unsaved: true, version: 9, held: null }),
    failed,
  );
  // Held by a conflict: not saved, for that reason, which Retry can't mend.
  assert.deepEqual(
    shownSaveState({
      state: idle,
      unsaved: true,
      version: 9,
      held: 'version 10 was saved first',
    }),
    { kind: 'failed', reason: 'version 10 was saved first' },
  );
  // A run in flight says so.
  assert.deepEqual(
    shownSaveState({ state: { kind: 'saving' }, unsaved: true, version: 9, held: null }),
    { kind: 'saving' },
  );
});

test('a failed save says its reason with one full stop, never two', () => {
  const words = saveStateWords({
    kind: 'failed',
    reason: "Couldn't reach the server. Your changes are kept in this browser.",
  });
  assert.equal(
    words.announce,
    "Not saved: Couldn't reach the server. Your changes are kept in this browser.",
  );
  assert.equal(
    words.label,
    "Not saved: Couldn't reach the server. Your changes are kept in this browser. Retry",
  );
});
