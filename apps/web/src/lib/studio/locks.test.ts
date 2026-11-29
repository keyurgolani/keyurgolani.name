import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCKS_KEY, readLocks, writeLocks } from './locks';

// Locks (Studio v1.1, §5.3.4): a Studio preference kept per browser, never site data.

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, String(value)),
  };
}

test('locks round-trip under studio.locks, ignore unknown axes, and fall back to memory when storage throws', () => {
  assert.equal(LOCKS_KEY, 'studio.locks');
  const store = memoryStorage();
  writeLocks(store, new Set(['colorScheme', 'displayMode']));
  assert.deepEqual([...readLocks(store)].sort(), ['colorScheme', 'displayMode']);
  store.setItem('studio.locks', '["colorScheme","nonsense"]');
  assert.deepEqual([...readLocks(store)], ['colorScheme']);
  store.setItem('studio.locks', '{not json');
  assert.deepEqual([...readLocks(store)], []);
  const throwing = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  } as unknown as Storage;
  assert.doesNotThrow(() => writeLocks(throwing, new Set(['variant'])));
  assert.deepEqual([...readLocks(throwing)], []);
  assert.deepEqual([...readLocks(null)], []);
  assert.doesNotThrow(() => writeLocks(null, new Set(['variant'])));
});

test('locks read and write under the key given', () => {
  const store = memoryStorage();
  writeLocks(store, new Set(['variant']), 'portfolio-demo:v1:locks');
  assert.equal(store.getItem('portfolio-demo:v1:locks'), '["variant"]');
  assert.equal(store.getItem(LOCKS_KEY), null, "the owner's key untouched");
  assert.deepEqual([...readLocks(store, 'portfolio-demo:v1:locks')], ['variant']);
  assert.deepEqual([...readLocks(store)], []);
});
