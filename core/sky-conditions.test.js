import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { contrailAt, contrailOutlook, criticalC, eveningLight, litWindows, mixingSlope, shadowHeightM, thresholdC } from './sky-conditions.js';
import { sunlitAbove, sunTimes } from './sun.js';

const ZURICH = [47.3779, 8.5403];
const utc = (s) => Date.parse(`${s}Z`);
const fmt = (ms) => new Date(ms).toISOString().slice(11, 16);

test('the shadow height agrees with sun.js sunlitAbove', () => {
  assert.equal(shadowHeightM(3), 0);
  for (const alt of [-1, -2, -3, -4.5]) {
    const h = shadowHeightM(alt);
    assert.equal(sunlitAbove(alt, h * 1.01), true);
    assert.equal(sunlitAbove(alt, h * 0.99), false);
  }
  assert.ok(Math.abs(shadowHeightM(-0.833 - 3.36) - 11000) < 200, 'about 3.4° of dip from 11 km');
});

test('higher planes stay lit longer, all within a winter dusk', () => {
  const day = sunTimes(utc('2026-12-12T12:00:00'), ...ZURICH);
  const w = litWindows(day.sunset, ...ZURICH);
  for (let i = 1; i < w.length; i++) assert.ok(w[i].until > w[i - 1].until);
  const minutes = (w.at(-1).until - day.sunset) / 60000;
  assert.ok(minutes > 15 && minutes < 35, `${minutes} min at 11 km`);
  assert.ok(w.at(-1).until < day.civilDusk, 'cruise height goes dark before civil dusk');
});

test('a light summer night far north keeps cruise height lit', () => {
  const tromso = [69.65, 18.96], day = sunTimes(utc('2026-05-10T12:00:00'), ...tromso);
  assert.equal(litWindows(day.sunset, ...tromso).at(-1).until, null);
});

test('the evening sentence follows the sun down', () => {
  const day = sunTimes(utc('2026-12-12T12:00:00'), ...ZURICH);
  assert.match(eveningLight(day.sunset - 3600000, ...ZURICH, fmt).line, /^Sunset at \d\d:\d\d\. Planes at cruise height stay in sunlight until about/);
  const dusk = eveningLight(day.sunset + 10 * 60000, ...ZURICH, fmt);
  assert.match(dusk.line, /planes above \d\.\d km still catch it/);
  assert.ok(dusk.now > 0 && dusk.now < 100);
  assert.match(eveningLight(day.sunset + 2 * 3600000, ...ZURICH, fmt).line, /^Every plane is in the Earth's shadow now/);
  assert.match(eveningLight(utc('2026-12-21T12:00:00'), 78.2, 15.6, fmt).line, /sun stays down/);
  assert.match(eveningLight(utc('2026-06-21T12:00:00'), 78.2, 15.6, fmt).line, /does not set/);
});

// Schumann 1996 fits the threshold for saturated air as -46.46 + 9.43 ln(G - 0.053) + 0.72 ln²(G - 0.053).
test('the contrail threshold matches Schumann 1996', () => {
  for (const p of [200, 250, 300]) for (const eta of [0.3, 0.4]) {
    const x = Math.log(mixingSlope(p, eta) - 0.053);
    assert.ok(Math.abs(thresholdC(p, eta) - (-46.46 + 9.43 * x + 0.72 * x * x)) < 0.5, `${p} hPa, eta ${eta}`);
  }
  assert.ok(thresholdC(250, 0.4) > thresholdC(250, 0.3), 'efficient engines make trails in warmer air');
  assert.ok(Math.abs(criticalC(250, 100) - thresholdC(250)) < 1e-6);
  assert.ok(criticalC(250, 0) < criticalC(250, 50) && criticalC(250, 50) < criticalC(250, 100));
});

test('each level: too warm, borderline, short or lasting', () => {
  const at = (tempC, rh) => contrailAt({ hPa: 250, tempC, rh, heightM: 10400 }).kind;
  const tc = criticalC(250, 40);
  assert.equal(at(-30, 40), 'none');
  assert.equal(at(tc + 1, 40), 'borderline');
  assert.equal(at(-55, 20), 'short');
  // At -55°C ice saturates at about 59.5% over water: trails persist only above it.
  assert.equal(at(-55, 58), 'short');
  assert.equal(at(-55, 61), 'lingering');
  assert.equal(contrailAt({ hPa: 250, tempC: -55, rh: 59.5, heightM: 10400 }).rhIce, 100);
});

test('the outlook: now, each level in words, and the next change', () => {
  const t0 = utc('2026-12-12T18:00:00'), hour = 3600000;
  const lv = (tempC, rh) => [{ hPa: 300, tempC: -38, rh: 30, heightM: 9200 }, { hPa: 250, tempC, rh, heightM: 10400 }];
  const hours = [{ t: t0 - hour, levels: lv(-30, 20) }, { t: t0, levels: lv(-56, 30) }, { t: t0 + hour, levels: lv(-56, 35) }, { t: t0 + 3 * hour, levels: lv(-58, 80) }];
  const o = contrailOutlook(hours, t0 + 10 * 60000, fmt);
  assert.equal(o.kind, 'short');
  assert.equal(o.at, t0);
  assert.deepEqual(o.levels.map((l) => l.label), ['9.2 km up, \u221238°C, probably no trails', '10 km up, \u221256°C, short trails likely']);
  assert.equal(o.later, 'From about 21:00, lasting trails look likely.');
  assert.equal(contrailOutlook([], t0, fmt), null);
  assert.equal(contrailOutlook([{ t: t0 + 5 * hour, levels: lv(-56, 30) }], t0, fmt), null, 'nothing for now yet');
});
