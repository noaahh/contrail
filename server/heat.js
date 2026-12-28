// The ground in squares a day at a time (core/heat.js), one packed row for each day and source: a table of
// station.sqlite, for what your antenna hears, and of tracks.sqlite, for where flights went.
import { addTo, packCells, unpackCells } from '../core/heat.js';
import { DAY_MS, dayOf } from '../core/time.js';

export const HEAT_TABLE = 'CREATE TABLE heat (day TEXT NOT NULL, src TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (day, src));';

export function createHeat(db, { width }) {
  return {
    // Adds the counts of some squares to a day.
    add(day, src, cells) {
      if (!cells.size) return;
      const had = db.get('SELECT data FROM heat WHERE day = ? AND src = ?', day, src), all = had ? unpackCells(had.data, width) : new Map();
      for (const [key, counts] of cells) addTo(all, key, counts);
      db.run('INSERT OR REPLACE INTO heat (day, src, data) VALUES (?, ?, ?)', day, src, packCells(all));
    },
    // The squares of the last `days` days (0: all) together, packed as text. src: of one source. Without it
    // each day has from every square the source that counted most there: the same flight is in several.
    read({ days, now, src = null }) {
      const all = new Map(), first = days ? dayOf(now - (days - 1) * DAY_MS) : '';
      let day = null, best = new Map();
      const total = (c) => c.reduce((s, v) => s + v, 0), close = () => { for (const [key, c] of best) addTo(all, key, c); best = new Map(); };
      for (const r of db.all(`SELECT day, data FROM heat WHERE day >= ?${src ? ' AND src = ?' : ''} ORDER BY day`, first, ...(src ? [src] : []))) {
        if (r.day !== day) { close(); day = r.day; }
        for (const [key, c] of unpackCells(r.data, width)) if (!best.has(key) || total(c) > total(best.get(key))) best.set(key, c);
      }
      close();
      return Buffer.from(packCells(all)).toString('base64');
    },
    since: () => db.get('SELECT min(day) AS day FROM heat').day,
    sources: () => db.all('SELECT DISTINCT src FROM heat ORDER BY src').map((r) => r.src),
    bytes: () => db.get('SELECT coalesce(sum(length(data)), 0) AS n FROM heat').n,
  };
}
