/**
 * Import this before a persisted store that a test updates. Recent Node versions
 * define an unusable localStorage that hides the jsdom one. It is not part of the
 * shared setup because some tests rely on running without a storage cache.
 */
const items = new Map<string, string>();

const storage: Storage = {
  get length() { return items.size; },
  key: index => [...items.keys()][index] ?? null,
  getItem: name => items.get(name) ?? null,
  setItem: (name, value) => { items.set(name, String(value)); },
  removeItem: name => { items.delete(name); },
  clear: () => items.clear(),
};

Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });

export {};
