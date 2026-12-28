// The browser build (screenshots only) has no such threads.
export const inBackground = async <A extends unknown[], R>(fn: (...args: A) => R, ...args: A): Promise<R> => fn(...args);
