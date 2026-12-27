import Storage from 'expo-sqlite/kv-store';

// Small synchronous key-value store (SQLite): a mark is on disk before the app says so.
export const storage = {
  get: (key: string): string | null => { try { return Storage.getItemSync(key); } catch { return null; } },
  set: (key: string, value: string) => { Storage.setItemSync(key, value); }, // throws when it could not
  remove: (key: string) => { Storage.removeItemSync(key); },
};
// What belongs to one server is kept under its address: another server never sees it.
export const partition = (origin: string, name: string) => `${name}|${origin}`;
