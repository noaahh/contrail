import { expect, test } from 'bun:test';
import { createPhotos, photoUrl, shown } from './photos';

const A = 'https://a.example/1.jpg', B = 'https://b.example/2.jpg';
function setup(have: string[] = []) {
  const asked: { url: string; signal: AbortSignal; ok: (u: string) => void; no: (e: Error) => void }[] = [], gone: string[] = [];
  const photos = createPhotos({
    cached: async (u) => (have.includes(u) ? `file:${u}` : null), discard: (u) => gone.push(u), waitMs: 20,
    download: (url, signal) => new Promise((ok, no) => asked.push({ url, signal, ok, no })),
  });
  return { photos, asked, gone, at: (u: string) => photos.get().entries.get(u)?.state };
}

test('only https addresses without credentials, named by their host', () => {
  expect(photoUrl(A)).toEqual({ url: A, host: 'a.example' });
  for (const v of ['http://a.example/1.jpg', 'https://me:pw@a.example/1.jpg', 'file:///x', 'javascript:1', 'x', '', null, undefined, 3]) expect(photoUrl(v)).toBeNull();
});
test('what is on the phone needs no request, and two who want the same share one', async () => {
  const s = setup([B]);
  await s.photos.look(B); await s.photos.load(B);
  expect([s.at(B), s.asked.length]).toEqual(['ready', 0]);
  await s.photos.look(A);
  const both = [s.photos.load(A), s.photos.load(A)];
  expect([s.at(A), s.asked.length]).toEqual(['loading', 1]);
  s.asked[0].ok('file:a'); await Promise.all(both);
  expect(s.at(A)).toBe('ready');
});
test('choosing another plane during a slow download: the late answer is dropped, for either plane', async () => {
  const s = setup(), first = s.photos.load(A);
  s.photos.leave(A);
  const second = s.photos.load(B);
  expect(s.asked[0].signal.aborted).toBe(true);
  s.asked[0].ok('file:late'); await first;
  expect([s.at(A), s.at(B)]).toEqual(['absent', 'loading']);
  s.asked[1].ok('file:b'); await second;
  expect(s.photos.get().entries.get(B)).toEqual({ state: 'ready', uri: 'file:b' });
  // Back to the first while its old request is still unwinding: only the new one counts.
  const again = s.photos.load(A), old = s.asked[2];
  s.photos.leave(A); const last = s.photos.load(A);
  old.no(new Error('aborted')); await again;
  expect(s.at(A)).toBe('loading');
  s.asked[3].ok('file:a'); await last;
  expect(s.at(A)).toBe('ready');
});
test('too slow, failed or no picture: it can be tried again', async () => {
  const s = setup();
  await s.photos.load(A); // nobody answers
  expect([s.at(A), s.asked[0].signal.aborted]).toEqual(['failed', true]);
  const again = s.photos.load(A); s.asked[1].ok('file:a'); await again;
  s.photos.broken(A);
  expect([s.at(A), s.gone]).toEqual(['failed', [A]]);
});
test('what is shown', () => {
  const is = (o: object) => { const r = shown({ meta: 'ok', url: A, network: true, open: true, ...o }); return [r.small, r.large]; };
  const absent = { state: 'absent' } as const, ready = { state: 'ready', uri: 'x' } as const;
  expect(is({ meta: 'pending', url: null })).toEqual(['still', 'still']);
  expect(is({ url: null })).toEqual([null, null]);
  expect(is({ meta: 'error', url: null })).toEqual([null, null]);
  expect(is({ entry: absent })).toEqual(['still', 'still']);
  expect(is({ entry: absent, open: false })).toEqual(['still', 'ask']);
  expect(is({ entry: { state: 'loading' }, open: false })).toEqual(['still', 'still']);
  expect(is({ entry: { state: 'failed' } })).toEqual(['still', 'retry']);
  expect(is({ entry: ready, open: false })).toEqual(['photo', 'photo']);
  expect(is({ entry: ready, network: false })).toEqual(['photo', 'photo']);
  expect(is({ entry: absent, network: false })).toEqual([null, null]);
  expect(is({ meta: 'pending', url: null, network: false })).toEqual([null, null]);
});
