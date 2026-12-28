import { expect, test } from 'bun:test';
import { newWhere, onFix, onTime, chooseHome, type Where } from '../lib/place';
import { ahead, standLine, statusOf } from './status';

const T = new Date(2026, 0, 5, 20, 38).getTime(), home = { lat: 45, lon: 6 };
const of = (where: Where, o = {}) => {
  const s = statusOf({ where, home, access: 'granted', chosenHome: false, feed: { state: 'live', at: T }, network: true, busy: false, hills: 'ready', away: false, now: T, ...o });
  return s && [s.title, ...s.actions.map((a) => a.title)];
};
const start = newWhere('auto', T - 9000, true), fix = (lat: number, at = T) => ({ lat, lon: 6, accuracy: 20, at });

test('one strip, the most useful problem first', () => {
  const lost = onTime(start, T);
  expect(of(start)).toBeNull();
  expect(of(lost)).toEqual(['No location fix · showing home', 'Retry']);
  expect(of(lost, { feed: { state: 'offline', at: T } })).toEqual(['Offline · last update 20:38', 'Retry']);
  expect(of(onFix(lost, fix(45.1), home, T, true))).toEqual(['Your location was found', 'Show here']);
  const here = onFix(start, fix(45.1), home, T);
  expect(of(here, { away: true, feed: { state: 'offline', at: T } })).toEqual(['Can’t reach Contrail', 'Retry']);
  expect(of(here, { away: true, busy: true })).toEqual(['Two other places are being watched.', 'Retry', 'Use home']);
  expect(of(here, { now: T + 70000 })).toEqual(['Last position · 20:38', 'Retry']);
  expect(of(here, { hills: 'flat' })).toEqual(['Hills unavailable · heights estimated', 'Retry']);
  const denied = newWhere('auto', T, false);
  expect(of(denied, { access: 'denied' })).toEqual(['Location off · showing home', 'Where you stand']);
  expect(of(chooseHome(denied), { access: 'denied' })).toBeNull(); // asked for: no reminder
});
test('ahead, and the line in the place sheet', () => {
  const p = (bearing: number, elevation = 20) => ({ now: { bearing, elevation, dist: 1 }, motion: 'left' }) as any;
  expect(ahead(p(355), 10)).toBe('Ahead · moving left');
  expect(ahead(p(100), 10)).toBe('To your right · moving left');
  expect(ahead(p(180), 10)).toBe('Behind you · moving left');
  expect(standLine(onFix(start, fix(45.02), home, T), home, 2400, false)).toBe('2.4 km from home · using home’s aircraft feed');
  expect(standLine(onFix(start, fix(45.01), home, T), home, 960, false)).toBe('1.0 km from home · using home’s aircraft feed');
  expect(standLine(onFix(start, fix(45), home, T), home, 0, false)).toBe('At home · following your location');
});
