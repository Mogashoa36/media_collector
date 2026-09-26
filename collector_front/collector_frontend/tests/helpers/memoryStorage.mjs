// A minimal in-memory `localStorage` for the node environment Vitest runs in.
//
// The popup relies on the real one persisting across a reload; every module that
// reads it only ever goes through getItem/setItem/removeItem/clear, so this stands
// in for it faithfully. Extracted from `discovery.test.mjs`, which had the same
// class inline, so the two suites cannot drift apart.
//
// Assign to `globalThis` before the first test touches a storage-backed module:
//   import { installMemoryStorage } from './helpers/memoryStorage.mjs';
//   const storage = installMemoryStorage();

export class MemoryStorage {
  constructor() {
    this.map = new Map();
  }

  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    this.map.set(key, String(value));
  }

  removeItem(key) {
    this.map.delete(key);
  }

  clear() {
    this.map.clear();
  }

  get length() {
    return this.map.size;
  }

  key(index) {
    return [...this.map.keys()][index] ?? null;
  }
}

/** Installs a fresh in-memory store on globalThis and returns it. */
export function installMemoryStorage() {
  const storage = new MemoryStorage();
  globalThis.localStorage = storage;
  return storage;
}
