// What the Station pages look back on (docs/station.md): how each source did, a minute at a time, and
// where in the sky your own receivers heard planes, a day at a time. In a database of its own,
// station.sqlite: it grows quickly and could be lost, unlike the passes and the logbook.
import { createFrame } from '../core/geo.js';
import { addTo, HEARD, squareAt } from '../core/heat.js';
import { hiddenBy, skylineRound } from '../core/horizon.js';
import { MINUTE } from '../core/health.js';
import { cellOf, levelCell, LOOK_MS, sightOf } from '../core/reception.js';
import { DAY_MS, dayOf } from '../core/time.js';
import { toFix } from '../core/tracker.js';
import { openDb } from './db.js';
import { createHeat, HEAT_TABLE } from './heat.js';

const MIGRATIONS = [
  `CREATE TABLE minutes (
     src TEXT NOT NULL, t INTEGER NOT NULL, polls INTEGER NOT NULL, fails INTEGER NOT NULL,
     planes REAL, heard REAL, msg_rate REAL, noise REAL, cpu REAL, PRIMARY KEY (src, t)) WITHOUT ROWID;
   CREATE INDEX minutes_t ON minutes (t);
   CREATE TABLE cells (
     day TEXT NOT NULL, src TEXT NOT NULL, az INTEGER NOT NULL, el INTEGER NOT NULL, range INTEGER NOT NULL,
     heard INTEGER NOT NULL, known INTEGER NOT NULL, both INTEGER NOT NULL, PRIMARY KEY (day, src, az, el, range)) WITHOUT ROWID;
   CREATE TABLE levels (
     day TEXT NOT NULL, src TEXT NOT NULL, sector INTEGER NOT NULL, dist INTEGER NOT NULL, level INTEGER NOT NULL,
     n INTEGER NOT NULL, PRIMARY KEY (day, src, sector, dist, level)) WITHOUT ROWID;`,
  HEAT_TABLE,
];
const KEEP_MINUTES_MS = 90 * DAY_MS;
const FRESH_MS = 30000; // an older position or message is no basis for a count
const TICK_MS = 5000;
const GROUND_MS = 5 * MINUTE; // a day of the ground is written as a whole, so not at every look
const MEANS = ['planes', 'heard', 'noise', 'cpu', 'msgRate'];

// dir: the data directory, null for memory (tests). horizon: createHomeHorizon(); compare(now): feed.compare.
export function createStation({ dir, simulated = false, config, sources, horizon, compare, now: clock = Date.now }) {
  const db = openDb(dir, { simulated, file: 'station.sqlite', migrations: MIGRATIONS });
  const { lat, lon, alt, eyeHeightM } = config.location, own = sources.filter((s) => s.own && s.can?.reception), others = sources.filter((s) => !s.own);
  const heat = createHeat(db, HEARD);
  let frame = null, hills = null;
  // The horizon is only worked out for someone with an antenna, or once the page asks where planes are.
  function stand() {
    if (frame) return;
    frame = createFrame(lat, lon, alt + horizon.geoid().undulation(lat, lon) + eyeHeightM);
    horizon.use((h) => { hills = h.horizon; frame = createFrame(lat, lon, h.ground + eyeHeightM); });
  }

  // Where a plane is in the sky from home, and what stands in front of it; null without a height.
  function sight(record, now) {
    stand();
    const f = record && toFix(record, horizon.geoid());
    if (!f) return null;
    const s = sightOf(frame, f);
    return { ...s, hidden: hiddenBy(hills, config.blocked, s.az, s.el, s.dist), age: now - record.pos_at };
  }

  // --- a minute at a time ---
  let open = null; // { t, by: src -> { polls, fails, sums } }
  const minuteOf = (now) => Math.floor(now / MINUTE) * MINUTE;
  function close() {
    if (!open) return;
    const { t, by } = open;
    open = null;
    db.tx(() => {
      for (const [src, m] of by) {
        const mean = (k) => (m.sums[k] ? m.sums[k][0] / m.sums[k][1] : null);
        // A restart within the minute: the polls add up, and the later half speaks for the rest.
        db.run(`INSERT INTO minutes (src, t, polls, fails, planes, heard, noise, cpu, msg_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT DO UPDATE SET polls = polls + excluded.polls, fails = fails + excluded.fails, planes = coalesce(excluded.planes, planes),
          heard = coalesce(excluded.heard, heard), noise = coalesce(excluded.noise, noise), cpu = coalesce(excluded.cpu, cpu), msg_rate = coalesce(excluded.msg_rate, msg_rate)`,
        src, t, m.polls, m.fails, ...MEANS.map(mean));
      }
    });
  }
  function minute(now) {
    if (open && open.t !== minuteOf(now)) close();
    return (open ??= { t: minuteOf(now), by: new Map(sources.map((s) => [s.id, { polls: 0, fails: 0, sums: {} }])) });
  }
  // createFeed's onPull.
  function pulled({ source, now, error, aircraft, reception, stats }) {
    const m = minute(now).by.get(source.id);
    m.polls++;
    if (error) { m.fails++; return; }
    const values = { planes: aircraft.length, heard: source.can?.reception ? reception.length : null, ...stats };
    for (const k of MEANS) if (Number.isFinite(values[k])) { const s = (m.sums[k] ??= [0, 0]); s[0] += values[k]; s[1]++; }
  }

  // --- the same counts on the ground ---
  let looked = new Map(); // day + src -> squares, not written yet
  function ground(day, src, square, counts) {
    const key = `${day}\n${src}`;
    if (!looked.has(key)) looked.set(key, new Map());
    addTo(looked.get(key), square, counts);
  }
  function writeGround() {
    if (looked.size) db.tx(() => { for (const [key, cells] of looked) heat.add(...key.split('\n'), cells); });
    looked = new Map();
  }

  // --- a look at the sky, every LOOK_MS ---
  function look(now) {
    const day = dayOf(now), cells = new Map(), levels = new Map();
    const add = (map, key, n) => { const v = map.get(key); if (v) n.forEach((x, i) => { v[i] += x; }); else map.set(key, n); };
    for (const p of compare(now)) {
      const s = p.at && now - p.at.pos_at < FRESH_MS && sight(p.at, now);
      if (!s) continue;
      const c = cellOf(s), known = others.some((o) => now - (p.by[o.id]?.posAt ?? 0) < FRESH_MS);
      for (const o of own) {
        const h = p.by[o.id], heard = !!h?.heardAt && now - h.heardAt < FRESH_MS;
        if (!heard && !known) continue;
        ground(day, o.id, squareAt(p.at.lat, p.at.lon, HEARD.level), [+heard, +known, +(heard && known)]);
        add(cells, `${o.id}\n${c.az}\n${c.el}\n${c.range}`, [+heard, +known, +(heard && known)]);
        const l = heard && levelCell(s, h.level);
        if (l) add(levels, `${o.id}\n${l.sector}\n${l.dist}\n${l.level}`, [1]);
      }
    }
    db.tx(() => {
      for (const [key, n] of cells) db.run(`INSERT INTO cells (day, src, az, el, range, heard, known, both) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT DO UPDATE SET heard = heard + excluded.heard, known = known + excluded.known, both = both + excluded.both`, day, ...split(key), ...n);
      for (const [key, n] of levels) db.run(`INSERT INTO levels (day, src, sector, dist, level, n) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT DO UPDATE SET n = n + excluded.n`, day, ...split(key), ...n);
    });
  }
  const split = (key) => { const [src, ...n] = key.split('\n'); return [src, ...n.map(Number)]; };

  const prune = (now = clock()) => db.run('DELETE FROM minutes WHERE t < ?', now - KEEP_MINUTES_MS);
  const timers = [];
  return {
    pulled, look, sight, prune,
    start() {
      prune();
      timers.push(setInterval(() => minute(clock()), TICK_MS), setInterval(prune, DAY_MS / 4)); // a minute without polls counts as well
      if (own.length) { stand(); timers.push(setInterval(() => { if (horizon.state() !== 'loading') look(clock()); }, LOOK_MS), setInterval(writeGround, GROUND_MS)); }
    },
    stop() { for (const t of timers) clearInterval(t); timers.length = 0; close(); writeGround(); db.close(); },

    // Per source the steps between from and to, those with a row: { t, polls, fails, planes, heard, msgRate, noise, cpu }.
    health({ from, to, step }) {
      minute(to);
      const by = Object.fromEntries(sources.map((s) => [s.id, []]));
      for (const { src, ...r } of db.all(`SELECT src, (t / ?) * ? AS t, sum(polls) AS polls, sum(fails) AS fails, avg(planes) AS planes, avg(heard) AS heard,
        avg(msg_rate) AS msgRate, avg(noise) AS noise, avg(cpu) AS cpu FROM minutes WHERE t >= ? AND t <= ? GROUP BY src, 2 ORDER BY 2`, step, step, Math.floor(from / step) * step, to)) by[src]?.push(r);
      return { since: db.get('SELECT min(t) AS t FROM minutes').t, by };
    },
    // The same counts by where on the ground the planes were, per own source: core/heat.js unpackCells.
    ground({ days, now = clock() }) {
      writeGround();
      return { since: heat.since(), horizon: horizon.state(), by: Object.fromEntries(own.map((s) => [s.id, heat.read({ days, now, src: s.id })])) };
    },
    // Counts of the last `days` days (0: all), per own source. skyline: deg for every degree round, hills and
    // `blocked` sectors together; core/reception.js reads the rows.
    reception({ days, now = clock() }) {
      stand();
      const first = days ? dayOf(now - (days - 1) * DAY_MS) : '';
      const by = Object.fromEntries(own.map((s) => [s.id, {
        cells: db.all('SELECT az, el, range, sum(heard) AS heard, sum(known) AS known, sum(both) AS both FROM cells WHERE src = ? AND day >= ? GROUP BY az, el, range', s.id, first).map(Object.values),
        levels: db.all('SELECT sector, dist, level, sum(n) AS n FROM levels WHERE src = ? AND day >= ? GROUP BY sector, dist, level', s.id, first).map(Object.values),
      }]));
      return {
        since: db.get('SELECT min(day) AS day FROM cells').day, horizon: horizon.state(), by,
        skyline: hills && skylineRound(hills, config.blocked),
        // Where you stand, for working out a direction: your eyes and sea level, m above the ellipsoid.
        home: { lat, lon, eye: frame.h, sea: horizon.geoid().undulation(lat, lon) },
      };
    },
  };
}
