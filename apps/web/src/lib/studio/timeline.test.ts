import test from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_LIMIT } from './history';
import { EMPTY_TIMELINE, record, stepBack, stepForward, type Step } from './timeline';

// One Undo across Look and Content (Studio v1.1, §5.4.3): a timeline of steps, a Look's pick
// or a text change, walked back and forward in the order they happened.

const look: Step = { kind: 'look' };
const text = (before: string, after: string): Step => ({
  kind: 'text',
  name: 'portfolio',
  before,
  after,
});

test('steps go back and forward in order, a new step clears Redo', () => {
  const three = [look, text('a', 'b'), look].reduce(record, EMPTY_TIMELINE);
  const first = stepBack(three)!;
  assert.deepEqual(first.step, look);
  const second = stepBack(first.timeline)!;
  assert.deepEqual(second.step, text('a', 'b'));
  const third = stepBack(second.timeline)!;
  assert.deepEqual(third.step, look);
  assert.equal(stepBack(third.timeline), null, 'nothing before the first step');
  // Forward again, in the order they happened.
  const again = stepForward(third.timeline)!;
  assert.deepEqual(again.step, look);
  assert.deepEqual(stepForward(again.timeline)!.step, text('a', 'b'));
  // A new step after an Undo drops what Redo held.
  const branched = record(second.timeline, text('a', 'c'));
  assert.equal(branched.future.length, 0);
  assert.equal(stepForward(branched), null);
  assert.deepEqual(stepBack(branched)!.step, text('a', 'c'));
});

test('the past keeps the newest HISTORY_LIMIT steps', () => {
  let timeline = EMPTY_TIMELINE;
  for (let at = 0; at < HISTORY_LIMIT + 5; at += 1)
    timeline = record(timeline, text(String(at), String(at + 1)));
  assert.equal(timeline.past.length, HISTORY_LIMIT);
  assert.deepEqual(timeline.past[0], text('5', '6'), 'the oldest five went');
});
