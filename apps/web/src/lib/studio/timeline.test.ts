import test from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_LIMIT } from './history';
import {
  EMPTY_TIMELINE,
  record,
  stepBack,
  stepForward,
  type Step,
  lookChange,
  versionClears,
} from './timeline';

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

test('a pick past the Look history cap is still a step, and a history that starts over clears (the review M1)', () => {
  const at = (past: number, future: number, commits: number) => ({ past, future, commits });
  assert.equal(lookChange(at(100, 0, 100), at(100, 0, 101)), 'step');
  assert.equal(lookChange(at(3, 0, 3), at(2, 1, 3)), null, 'Undo moving through it');
  assert.equal(lookChange(at(3, 0, 7), at(0, 0, 0)), 'clear');
});

test('the draft going away, or another tab saving, clears the timeline; this tab saving keeps it (the review M2)', () => {
  assert.equal(versionClears('d:3', 'd:4', true), false, 'this tab saved');
  assert.equal(versionClears('d:3', 'd:4', false), true, 'another tab saved');
  assert.equal(versionClears('d:3', null, true), true, 'a discard or a publish ended it');
  assert.equal(versionClears(null, 'd:1', true), false, 'the first edit started it');
});
