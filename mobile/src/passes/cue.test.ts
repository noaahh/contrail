import { describe, expect, test } from 'bun:test';
import { cueOf, emptyCue, feedState, strip, whileQuick, type Cue, type Feed, type Plane } from './cue';
import { hhmm } from '@core/time.js';
import { inTime, routeLine } from './words';

const T = new Date(2026, 5, 10, 20, 38).getTime();
const live: Feed = { state: 'live', at: T - 2000 };
const plane = (o: Partial<Plane> = {}): Plane => ({
  id: 'a.IBE631.x', hex: 'a', name: 'Iberia A319', callsign: 'IBE631', registration: 'EC-XXX', type: 'A319', aircraft: null, airline: 'Iberia',
  origin: 'MAD', destination: 'ZRH', originCity: 'Madrid', destinationCity: 'Zurich',
  now: { bearing: 225, elevation: 12, dist: 40000 }, hidden: null, inView: false,
  opening: { at: T + 221000, bearing: 225, elevation: 38 }, closesAt: T + 400000, pass: true, receding: false, turning: false,
  motion: 'right', fixAt: T - 3000, lostAt: null, reason: 'A rare visitor here', altFt: 36000, level: 'FL360', gs: 440, vs: 0, vsKnown: true, manufacturer: null, routeStatus: 'none', progress: null, fit: null, track: 40, source: null, squawk: null, photo: null, metaStatus: 'none', ...o,
});
const cue = (o: Partial<Plane> = {}, c: { now?: number; feed?: Feed; hills?: any } = {}) => cueOf(plane(o), { now: T, feed: live, hills: 'ready', ...c });

describe('times', () => {
  test('seconds only within five minutes, never negative', () => {
    expect(inTime(221000)).toBe('in 3:41');
    expect(inTime(300000)).toBe('in 5:00');
    expect(inTime(301000)).toBe('in about 5 min');
    expect(inTime(8 * 60000 + 10000)).toBe('in about 8 min');
    expect(inTime(-5000)).toBe('in 0:00');
    expect(hhmm(T)).toBe('20:38');
  });
  test('the route says only what is known', () => {
    expect(routeLine({ originCity: 'Madrid', destinationCity: 'Zurich', callsign: 'IB631' })).toBe('Madrid to Zurich · IB631');
    expect(routeLine({ destinationCity: 'Zurich', registration: 'EC-XXX' })).toBe('To Zurich · EC-XXX');
    expect(routeLine({ originCity: 'Madrid' })).toBe('From Madrid');
    expect(routeLine({ registration: 'EC-XXX' })).toBe('EC-XXX');
    expect(routeLine({})).toBe('Route unknown');
  });
});

describe('a plane', () => {
  test('ahead of its opening it uses the opening, not the best view', () => {
    const c = cue();
    expect(c.time).toBe('in 3:41');
    expect(c.line).toBe('From the south west · halfway up');
    expect(c.body).toBe('In 3:41, look south west, about halfway up the sky.');
    expect(c.detail).toBe('A rare visitor here');
    expect([c.find, c.aim, c.lock]).toEqual([true, 'opening', false]);
  });
  test('open: the live direction, and look now only once confirmed', () => {
    const now = { bearing: 180, elevation: 38, dist: 9000 };
    const c = cue({ inView: true, now });
    expect([c.kind, c.time, c.body, c.detail]).toEqual(['open', 'Look now', 'Look south, about halfway up the sky.', 'Moving right · 38° up']);
    const flat = cue({ inView: true, now }, { hills: 'flat' });
    expect([flat.time, flat.lock]).toEqual([null, false]);
  });
  test('an opening that has come without the plane in view never says now', () => {
    const c = cue({}, { now: T + 230000, feed: { state: 'live', at: T + 229000 } });
    expect(c.time).toBeNull();
    expect(c.find).toBe(false);
  });
  test('nearly overhead there is no compass direction', () => {
    expect(cue({ inView: true, now: { bearing: 200, elevation: 81, dist: 2000 } }).body).toBe('Look almost straight overhead.');
    expect(cue({ opening: { at: T + 60000, bearing: 200, elevation: 75 } }).body).toBe('In 1:00, look almost straight overhead.');
  });
  test('turning: no timer and no future marker, live guidance goes on', () => {
    const c = cue({ turning: true, now: { bearing: 270, elevation: 20, dist: 9000 } });
    expect([c.status, c.line, c.time, c.find, c.aim]).toEqual(['Turning · timing uncertain', 'Watch the sky to the west.', null, false, null]);
    expect(cue({ turning: true, inView: true }).aim).toBe('live');
  });
  test('behind the hills or blocked', () => {
    const c = cue({ hidden: 'hill' });
    expect([c.status, c.line, c.aim]).toEqual(['Behind the hills', 'Look south west in 3:41.', 'opening']);
    const none = cue({ hidden: 'blocked', opening: null });
    expect([none.status, none.line, none.find, none.lock]).toEqual(['Blocked from home', 'No clear view predicted.', false, false]);
  });
  test('leaving, then ended', () => {
    const c = cue({ inView: true, receding: true });
    expect([c.status, c.find]).toEqual(['Moving away', true]);
    const e = cue({ opening: null, closesAt: T - 1000, receding: true });
    expect([e.status, e.spot, e.back, e.find]).toEqual(['That pass has ended.', true, true, false]);
  });
  test('lost while the feed is fresh; back to the sky only after a minute', () => {
    const c = cue({ lostAt: T - 20000 });
    expect([c.status, c.line, c.find, c.aim, c.back]).toEqual(['Lost track of Iberia A319', 'Last seen at 20:37.', false, null, false]);
    expect(cue({ lostAt: T - 60000 }).back).toBe(true);
  });
  test('a delayed or lost feed stops all guidance and keeps the mark', () => {
    for (const feed of [{ state: 'delayed', at: T - 20000 }, { state: 'offline', at: T - 90000 }] as Feed[]) {
      const c = cue({ inView: true }, { feed });
      expect([c.time, c.find, c.aim, c.lock, c.spot]).toEqual([null, false, null, false, true]);
    }
  });
});

describe('the feed', () => {
  const f = (o: any) => feedState({ now: T, since: T - 60000 * 5, goodAt: T - 1000, network: true, ...o });
  test('states by age', () => {
    expect(f({}).state).toBe('live');
    expect(f({ goodAt: T - 15000 }).state).toBe('live');
    expect(f({ goodAt: T - 15001 }).state).toBe('delayed');
    expect(f({ goodAt: T - 60000 }).state).toBe('offline');
    expect(f({ network: false }).state).toBe('offline');
  });
  test('starting, with a retry after eight seconds', () => {
    expect(f({ goodAt: null, since: T - 1000 })).toEqual({ state: 'starting', slow: false });
    expect(f({ goodAt: null, since: T - 8000 })).toEqual({ state: 'starting', slow: true });
    expect(f({ goodAt: T - 30000, since: T - 1000 }).state).toBe('starting'); // back from a pause
    expect(f({ goodAt: null, network: false })).toEqual({ state: 'offline', at: null });
  });
  test('one strip, the most useful first', () => {
    expect(strip({ state: 'offline', at: T }, 'flat')).toEqual({ title: 'Offline · last update 20:38', note: 'Check your tailnet.', retry: true });
    expect(strip({ state: 'offline', at: null }, 'flat')!.title).toBe('Connect to load your sky.');
    expect(strip({ state: 'delayed', at: T }, 'flat')!.title).toBe('Updates delayed · 20:38');
    expect(strip({ state: 'starting', slow: true }, 'loading')).toEqual({ title: 'Checking the sky…', retry: true });
    expect(strip(live, 'loading')!.title).toBe('Loading the hills · heights estimated');
    expect(strip(live, 'flat')!.title).toBe('Hills unavailable · heights estimated');
    expect(strip(live, 'ready')).toBeNull();
  });
  test('nothing to feature', () => {
    expect(emptyCue(live, 4)).toEqual({ title: 'Nothing coming over yet', line: 'Tap a plane or check back later.' });
    expect(emptyCue(live, 0)).toEqual({ title: 'The sky is quiet.', line: null });
    expect(emptyCue({ state: 'starting', slow: false }, 0).title).toBe('Checking the sky…');
  });
});

test('moving quickly takes the way there, not what is lost, over or paused', () => {
  const c = (o: object) => ({ kind: 'forecast', time: 'in 3:00', status: 'Behind the hills', line: 'l', body: 'Look south.', detail: 'd', find: true, spot: true, back: false, aim: 'opening', lock: false, ...o }) as Cue;
  expect(whileQuick(c({}))).toMatchObject({ time: null, status: null, body: 'Find resumes when you slow down.', detail: 'd', spot: true });
  const lost = c({ kind: 'lost', find: false });
  expect(whileQuick(lost)).toBe(lost);
});
