import { expect, test } from 'bun:test';
import { createEncounters } from './encounter';

const T = 1.78e12, MIN = 60000;
const ibe = { hex: 'abc123', callsign: 'IBE631' };

test('one flight keeps its identity across revisions and gaps in the callsign', () => {
  const e = createEncounters(), first = e.observe({ hex: 'abc123', callsign: null }, T);
  for (const [i, callsign] of ['IBE631', null, 'IBE631'].entries()) expect(e.observe({ hex: 'abc123', callsign }, T + i * MIN)).toBe(first);
  expect(e.resolve(first.id)).toBe(first);
  expect(first.at).toBe(T);
});

test('a later flight of the same aircraft is another encounter, and the old link stays dead', () => {
  const e = createEncounters(), a = e.observe(ibe, T).id;
  const b = e.observe({ hex: 'abc123', callsign: 'IBE632' }, T + 20 * MIN);
  expect(b.id).not.toBe(a);
  expect(e.resolve(a)).toBeNull();
  // The same callsign again the next day.
  const c = e.observe({ hex: 'abc123', callsign: 'IBE632' }, T + 24 * 60 * MIN);
  expect(c.id).not.toBe(b.id);
  expect(e.resolve(b.id)).toBeNull();
});

test('after a restart a link still finds its flight, and never another', () => {
  const id = createEncounters().observe(ibe, T).id;
  const again = createEncounters();
  expect(again.resolve(id)).toBeNull(); // not back yet
  const now = again.observe(ibe, T + 3 * MIN);
  expect(again.resolve(id)).toBe(now);
  const other = createEncounters();
  other.observe({ hex: 'abc123', callsign: 'IBE632' }, T + 3 * MIN);
  expect(other.resolve(id)).toBeNull();
  const unnamed = createEncounters();
  unnamed.observe({ hex: 'abc123', callsign: null }, T + 30 * MIN);
  expect(unnamed.resolve(id)).toBeNull();
  const late = createEncounters();
  late.observe(ibe, T + 61 * MIN);
  expect(late.resolve(id)).toBeNull();
});

test('garbage is no pass', () => {
  const e = createEncounters();
  e.observe(ibe, T);
  for (const id of ['', 'abc123', 'abc123.IBE631', '../..', 'abc123.IBE631.!']) expect(e.resolve(id)).toBeNull();
});
