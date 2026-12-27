// The browser build is only for screenshots (README.md).
export const storage = {
  get: (key: string): string | null => localStorage.getItem(key),
  set: (key: string, value: string) => { localStorage.setItem(key, value); },
  remove: (key: string) => { localStorage.removeItem(key); },
};
export const partition = (origin: string, name: string) => `${name}|${origin}`;
