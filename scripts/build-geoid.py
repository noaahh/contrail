# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "tifffile", "imagecodecs"]
# ///
"""Builds core/assets/egm2008-30min.bin, the geoid grid core/geoid.js reads.

Source: NGA's EGM2008 geoid undulations (public domain), as the 2.5' grid PROJ publishes,
https://cdn.proj.org/us_nga_egm08_25.tif (sha256 4191d471eefebf24091b56dbc604353cb3b8cf8cc70e448bb9ae56a272bef17a).
Its nodes are points (PixelIsPoint): rows from 90N to 90S, columns from 180W eastwards.
Every 12th node in both directions gives the 30' grid; nothing is averaged, so the kept nodes
are exact. Bilinear interpolation in the 30' grid is within 0.83 m of the 2.5' grid for 99%
of the globe (rms 0.2 m, worst 6.6 m next to deep-sea trenches).

Format, gzip-compressed: int16 little endian. Header [rows, cols, unitsPerMetre, 0], then
rows x cols values in decimetres, each row stored as differences from the previous value
(the first from 0), which is what makes it compress to about 170 kB.

    curl -O https://cdn.proj.org/us_nga_egm08_25.tif
    uv run scripts/build-geoid.py us_nga_egm08_25.tif
"""
import gzip
import sys
from pathlib import Path

import numpy as np
import tifffile

STEP = 12  # 2.5' nodes per 30'
UNITS = 10  # per metre

src = tifffile.imread(sys.argv[1])
assert src.shape == (4321, 8640), src.shape
grid = np.round(src[::STEP, ::STEP].astype(np.float64) * UNITS).astype(np.int32)
rows, cols = grid.shape
deltas = np.diff(grid, axis=1, prepend=0)
assert np.abs(deltas).max() < 32768
out = np.concatenate([np.array([rows, cols, UNITS, 0]), deltas.ravel()]).astype('<i2')
dest = Path(__file__).resolve().parent.parent / 'core' / 'assets' / 'egm2008-30min.bin'
dest.write_bytes(gzip.compress(out.tobytes(), compresslevel=9, mtime=0))
print(f'{dest}: {rows}x{cols}, {dest.stat().st_size / 1024:.0f} kB')
