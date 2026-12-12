import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { conditions, conditionsSummary, skyWords, timeOfDay, windWords } from './conditions.js';

const metar = (o) => ({ wdir: 270, wspd: 6, wgst: null, wx: null, ...o });
const AP = {
  icao: 'XAAA', name: 'Example Airport', landing: [{ id: '28', n: 5 }], departing: [{ id: '32', n: 3 }],
  metar: metar(), runways: [{ id: '28', hdg: 275 }, { id: '10', hdg: 95 }, { id: '32', hdg: 317 }, { id: '14', hdg: 137 }],
};

test('wind and weather words', () => {
  assert.equal(windWords(metar()), 'light west wind');
  assert.equal(windWords(metar({ wspd: 18, wdir: 45 })), 'strong north east wind');
  assert.equal(windWords(metar({ wspd: 9, wdir: 'VRB' })), 'moderate variable wind');
  assert.equal(windWords(metar({ wspd: 12, wgst: 28 })), 'moderate west wind, gusty');
  assert.equal(windWords(metar({ wspd: 0 })), 'calm');
  assert.equal(windWords(null), null);
  assert.equal(skyWords(metar({ wx: '-RA' })), 'light rain');
  assert.equal(skyWords(metar({ wx: '+SHRA' })), 'heavy rain');
  assert.equal(skyWords(metar({ wx: 'BR' })), 'hazy');
  assert.equal(skyWords(metar({ wx: 'VCTS' })), 'thunderstorms around');
  assert.equal(timeOfDay(21), 'tonight');
  assert.equal(timeOfDay(19), 'this evening');
  assert.equal(timeOfDay(8), 'this morning');
});

test('the pill: landing direction is where they come from, then the wind', () => {
  assert.equal(conditions([AP], { hour: 21 }), 'Example lands from the east tonight · light west wind');
  assert.equal(conditions([{ ...AP, landing: [], departing: [] }], { hour: 21 }), 'Light west wind at Example');
  assert.equal(conditions([{ ...AP, metar: metar({ wx: '-RA' }) }], { hour: 9 }), 'Example lands from the east this morning · light west wind · light rain');
  assert.equal(conditions([{ ...AP, landing: [], metar: null }], { hour: 9 }), null);
  assert.equal(conditions([], { hour: 9 }), null);
  // the airport with runway use wins over one listed first without
  const quiet = { ...AP, icao: 'XBBB', name: 'Quiet Airfield', landing: [] };
  assert.match(conditions([quiet, AP], { hour: 12 }), /^Example lands/);
});

test('the longer summary', () => {
  assert.equal(conditionsSummary([AP]), 'Example is landing from the east and departing to the north west. Light west wind.');
  assert.equal(conditionsSummary([{ ...AP, landing: [], departing: [], metar: metar({ wspd: 0 }) }]),
    'No runway traffic seen at Example in the last 15 minutes. Calm.');
  assert.equal(conditionsSummary([]), null);
});
