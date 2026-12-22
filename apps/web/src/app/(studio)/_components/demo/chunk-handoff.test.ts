import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkHandoff } from './chunk-handoff';

// The handoff of Demo Studio's browser backend from Studio's entry to the demo shell (#9): the
// request the entry hands over is the one the shell takes, it's held while it holds so nothing
// is fetched twice, a failed one is never handed out again, and one that fails before anyone
// takes it never goes unhandled.

/** A load that counts its calls, each answered by the next of `answers`, or a resolve. */
function loads(...answers: Array<'fail' | 'ok'>) {
  const made: Promise<string>[] = [];
  const load = () => {
    const answer = answers[made.length] ?? 'ok';
    const call = made.length + 1;
    const chunk =
      answer === 'fail'
        ? Promise.reject(new Error(`load ${call} failed`))
        : Promise.resolve(`chunk ${call}`);
    made.push(chunk);
    return chunk;
  };
  return { load, made };
}

/** The unhandled rejections Node reports while `run` runs and a few turns after. */
async function unhandledDuring(run: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const hear = (reason: unknown) => seen.push(reason);
  process.on('unhandledRejection', hear);
  try {
    await run();
    for (let turn = 0; turn < 5; turn += 1) await new Promise((done) => setImmediate(done));
  } finally {
    process.off('unhandledRejection', hear);
  }
  return seen;
}

test('the request handed over is the one taken, and taking it asks for nothing more', async () => {
  const given = loads('ok');
  const taken = loads('ok');
  const handoff = chunkHandoff<string>();
  handoff.give(given.load());
  const chunk = handoff.take(taken.load);
  assert.equal(chunk, given.made[0]);
  assert.equal(await chunk, 'chunk 1');
  assert.equal(taken.made.length, 0, 'the taker asked for nothing');
});

test('a request that holds is held: a later take() gets it again and nothing is fetched twice', async () => {
  const given = loads('ok');
  const taken = loads('ok');
  const handoff = chunkHandoff<string>();
  handoff.give(given.load());
  await handoff.take(taken.load);
  assert.equal(handoff.take(taken.load), given.made[0]);
  assert.equal(taken.made.length, 0);
});

test('with nothing handed over, take() asks for itself, and holds that', async () => {
  const { load, made } = loads('ok', 'ok');
  const handoff = chunkHandoff<string>();
  assert.equal(await handoff.take(load), 'chunk 1');
  assert.equal(await handoff.take(load), 'chunk 1');
  assert.equal(made.length, 1);
});

test('a request that fails before anyone takes it goes unhandled nowhere, and its taker hears it', async () => {
  const given = loads('fail');
  const taken = loads('ok');
  const handoff = chunkHandoff<string>();
  const unhandled = await unhandledDuring(async () => {
    handoff.give(given.load());
  });
  assert.deepEqual(unhandled, []);
  // The failure has settled, so this taker asks afresh: a retry, not the failed request.
  assert.equal(await handoff.take(taken.load), 'chunk 1');
});

test('a taker that holds the failing request hears the failure, and the next take() starts a fresh request', async () => {
  const given = loads('fail');
  const taken = loads('ok');
  const handoff = chunkHandoff<string>();
  handoff.give(given.load());
  const first = handoff.take(taken.load);
  assert.equal(first, given.made[0]);
  await assert.rejects(first, /load 1 failed/);
  const retry = handoff.take(taken.load);
  assert.notEqual(retry, given.made[0], 'not the failed request again');
  assert.equal(await retry, 'chunk 1');
  assert.equal(taken.made.length, 1);
});

test('a fresh request that fails is let go too, so each retry asks again', async () => {
  const { load, made } = loads('fail', 'fail', 'ok');
  const handoff = chunkHandoff<string>();
  await assert.rejects(handoff.take(load), /load 1 failed/);
  await assert.rejects(handoff.take(load), /load 2 failed/);
  assert.equal(await handoff.take(load), 'chunk 3');
  assert.equal(made.length, 3);
});
