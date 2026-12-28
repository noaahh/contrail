// Builds core/assets/stars.bin, the stars of the night sky, from the Yale Bright Star Catalogue,
// 5th revised edition (Hoffleit & Warren 1991), as distributed by the SAO Telescope Data Center:
//   curl -O http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz && gunzip bsc5.dat.gz
//   bun scripts/build-stars.js bsc5.dat [maxMag=5.5]
// The catalogue is distributed freely by NASA's Astronomical Data Center and the CDS and is
// commonly treated as public domain. Fixed-width columns (catalogue ReadMe): J2000 RA bytes
// 76-83, Dec 84-90, V magnitude 103-107, B-V 110-114. Format of the output: core/astro.js parseStars.
import { readFileSync, writeFileSync } from 'node:fs';
import { encodeStars } from '../core/astro.js';

const [file, maxArg] = process.argv.slice(2);
if (!file) throw new Error('usage: bun scripts/build-stars.js bsc5.dat [maxMag]');
const maxMag = +(maxArg ?? 5.5);
const col = (line, a, b) => line.slice(a - 1, b).trim();
const stars = [];
for (const line of readFileSync(file, 'latin1').split('\n')) {
  const rah = col(line, 76, 77), mag = parseFloat(col(line, 103, 107));
  if (!rah || !Number.isFinite(mag) || mag > maxMag) continue; // a few entries are novae or galaxies without a position
  const ra = (+rah + +col(line, 78, 79) / 60 + +col(line, 80, 83) / 3600) * 15;
  const sign = col(line, 84, 84) === '-' ? -1 : 1;
  const dec = sign * (+col(line, 85, 86) + +col(line, 87, 88) / 60 + +col(line, 89, 90) / 3600);
  const bv = parseFloat(col(line, 110, 114));
  stars.push({ ra, dec, mag, bv: Number.isFinite(bv) ? bv : 0.6 });
}
stars.sort((a, b) => a.mag - b.mag); // brightest first: drawn last would cover them, so the renderer reverses
const out = new URL('../core/assets/stars.bin', import.meta.url);
writeFileSync(out, encodeStars(stars));
console.log(`${stars.length} stars to V ${maxMag} -> ${out.pathname}`);
