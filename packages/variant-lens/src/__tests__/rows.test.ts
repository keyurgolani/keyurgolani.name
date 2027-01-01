import assert from 'node:assert/strict';
import test from 'node:test';
import { placesOf, type Weighed } from '../rows';

// The rows the server plans for a run's cards.

const record = (change: Partial<Weighed> = {}): Weighed => ({
  title: 20,
  letters: 120,
  listed: 0,
  items: 0,
  cited: 0,
  long: false,
  ...change,
});
const spans = (records: readonly Weighed[], window?: 'wide' | 'middle') =>
  placesOf(records, window).map(({ span }) => span);

test('cards alike share a row whole: quarters, thirds or halves on a wide window, no quarter on a middle one', () => {
  assert.deepEqual(spans(Array.from({ length: 4 }, () => record())), [3, 3, 3, 3]);
  assert.deepEqual(spans(Array.from({ length: 3 }, () => record())), [4, 4, 4]);
  assert.deepEqual(spans([record(), record()]), [6, 6]);
  for (let length = 2; length <= 9; length += 1)
    assert.ok(
      !spans(
        Array.from({ length }, () => record()),
        'middle',
      ).includes(3),
      `${length} cards`,
    );
});

test('a card with a word a third would break has half the grid', () => {
  for (const window of ['wide', 'middle'] as const) {
    const planned = spans([record(), record({ long: true }), record(), record()], window);
    assert.ok(planned[1]! >= 6, `${window}: ${planned.join(' ')}`);
  }
});

test('a long card stands beside short ones over more than one row, so none has its foot blank', () => {
  const [tall, ...rest] = placesOf([record({ letters: 900 }), ...Array(4).fill(record())]);
  assert.deepEqual(tall, { span: 6, rows: 2 });
  assert.deepEqual(
    rest.map(({ span, rows }) => [span, rows]),
    Array(4).fill([3, 1]),
  );
});

test('every record has a place, in order, and a record alone takes half', () => {
  for (let length = 0; length <= 12; length += 1)
    for (const window of ['wide', 'middle'] as const)
      assert.equal(
        placesOf(
          Array.from({ length }, (_, at) => record({ letters: 60 + at * 90 })),
          window,
        ).length,
        length,
      );
  assert.deepEqual(placesOf([record({ listed: 300, items: 5, letters: 500 })]), [
    { span: 6, rows: 1 },
  ]);
});
