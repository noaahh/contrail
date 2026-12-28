import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AMBER, PALETTES, contrast, over, phaseOf, themeVars } from './theme.js';

test('phases from the sun altitude', () => {
  assert.equal(phaseOf(30), 'day');
  assert.equal(phaseOf(6), 'day');
  assert.equal(phaseOf(2), 'golden');
  assert.equal(phaseOf(-4), 'golden');
  assert.equal(phaseOf(-8), 'dusk');
  assert.equal(phaseOf(-12), 'dusk');
  assert.equal(phaseOf(-30), 'night');
});

// Text sits on glass over the sky, which can be anything from black to a white cloud. Check the
// worst case for each: the glass over white and over black.
test('text keeps 4.5:1 contrast in every phase, over a bright or a dark sky', () => {
  assert.equal(contrast('#ffffff', '#000000').toFixed(0), '21');
  for (const [phase, p] of Object.entries(PALETTES)) {
    for (const sky of ['#ffffff', '#000000', '#87b5e8', '#f2a65a']) {
      for (const surface of ['card', 'panel', 'sheet']) {
        const bg = over(p[surface], sky);
        for (const [name, fg] of [['ink', p.ink], ['soft', p.soft], ['amber', AMBER]]) {
          const c = contrast(fg, bg);
          assert.ok(c >= 4.5, `${phase} ${name} on ${surface} over ${sky}: ${c.toFixed(2)}`);
        }
      }
    }
    // The amber button's label.
    assert.ok(contrast('#1b2233', AMBER) >= 4.5);
  }
});

test('the first paint (index.css) matches the night palette', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
  for (const [k, v] of Object.entries(themeVars('night'))) assert.ok(root.includes(`${k}: ${v};`), `${k}: ${v}`);
});
