import test from 'node:test';
import assert from 'node:assert/strict';
import { AXES } from './appearance';
import { DOCK_ORDER, SETTING_LABEL } from './labels';

// The dock's words (v1.1 §5.3.1): the owner's words in the UI, the axes' own names everywhere else.

test("the dock names each setting in the owner's words, in dock order", () => {
  assert.deepEqual(
    DOCK_ORDER.map((axis) => SETTING_LABEL[axis]),
    ['Layout', 'Colors', 'Fonts', 'Style', 'Light & dark'],
  );
  assert.deepEqual([...DOCK_ORDER].sort(), [...AXES].sort(), 'every axis once');
});
