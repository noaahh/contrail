// Is it what it should be? For anything that comes from a file, a request, a server or storage.
export const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
/** A number within lo and hi. @type {(v: unknown, lo: number, hi: number) => v is number} */
export const finite = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
