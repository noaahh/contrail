import { expect, test } from 'bun:test';
import * as core from './place.js';
import * as web from '../src/place.js';

const config = {
  location: { lat: 46.5, lon: 7.5, alt: 420, eyeHeightM: 11 },
  radiusNm: 60, nearHomeNm: 15, blocked: [[0, 90, 20]], airports: [{ icao: 'XXXX' }],
};
const places = [null, {}, 'here', { lat: 999, lon: 8 }, { lat: 46.50005, lon: 7.50005 }, { lat: 46.55, lon: 7.55 }, { lat: 45.2044123, lon: 6.1432123 }];

test('home, near home and away', () => {
  expect(core.standing(config, null)).toMatchObject({ location: config.location, where: { atHome: true, away: false }, query: null });
  expect(core.standing(config, places[5], 2)).toMatchObject({ location: { alt: null, eyeHeightM: 2 }, blocked: [], where: { atHome: false, away: false }, query: null });
  expect(core.standing(config, places[6])).toMatchObject({ where: { away: true }, query: { lat: 45.20441, lon: 6.14321 } });
});

test('the web app re-exports core/place.js', () => {
  expect(web.standing).toBe(core.standing);
  expect(web.parseCoords).toBe(core.parseCoords);
  for (const c of [config, { ...config, nearHomeNm: undefined }]) for (const p of places) for (const eye of [null, 1.7, 'tall', 900]) {
    const a = core.standing(c, p, eye);
    expect(a.location.eyeHeightM).toBe(typeof eye === 'number' && eye <= 500 ? eye : config.location.eyeHeightM);
  }
  expect(core.parseCoords('46.5, 7.5')).toEqual({ lat: 46.5, lon: 7.5 });
  expect(core.parseCoords('46.5 N 7.5 W')).toEqual({ lat: 46.5, lon: -7.5 });
  expect(core.parseCoords('https://maps.example/@46.5,7.5,12z')).toEqual({ lat: 46.5, lon: 7.5 });
  expect(core.parseCoords('#lat=46.5&lon=7.5')).toEqual({ lat: 46.5, lon: 7.5 });
  for (const s of ['999, 0', 'home', '']) expect(core.parseCoords(s)).toBeNull();
});
