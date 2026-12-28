import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, X } from 'lucide-react';
import { readPlanes, readReception, watchFrames } from '../api.js';
import { distance } from '../../core/geo.js';
import { PAIR_MS } from '../../core/mode-s.js';
import { addFrames, fromHome, GROUPS, KEEP, KINDS, latestPosition, placeOf, rulers } from '../../core/trace.js';
import { hhmm } from '../../core/time.js';
import { age, compass, km, metres, number } from '../../core/words.js';
import { useStore, useWidth } from '../ui/hooks.js';
import { cx } from '../ui/bits.jsx';
import { Asking, Heading, Nothing, NoReceiver, Pick, usePoll } from './parts.jsx';
import { choose } from './Station.jsx';

const RENEW_MS = 5000; // nothing chosen: how long one message stays before the next takes its place
const COLOR = { format: '#8f9bb0', address: '#4f8fe6', payload: '#c98a1f', parity: '#3f9d86' };
const clock = (t) => { const d = new Date(t); return `${hhmm(t)}:${String(d.getSeconds()).padStart(2, '0')}.${String(d.getMilliseconds()).padStart(3, '0')}`; };
const deg = (v, n = 4) => `${v.toFixed(n)}°`;

// The messages as they come, newest last, while the tab is in front. hex: of one plane, null: a sample.
function useFrames(hex, src) {
  const [s, set] = useState({ key: null, list: [], state: 'connecting' }), key = `${hex} ${src}`;
  useEffect(() => {
    if (!src) return;
    let stop = null;
    const follow = () => {
      if (document.hidden) { stop?.(); stop = null; return; }
      stop ??= watchFrames({ hex, src,
        onData: (d) => set((was) => ({ key, state: d.state, list: addFrames(was.key === key ? was.list : [], d.frames) })),
        onError: () => set((was) => ({ ...was, state: 'gone' })) });
    };
    follow();
    document.addEventListener('visibilitychange', follow);
    return () => { stop?.(); document.removeEventListener('visibilitychange', follow); };
  }, [hex, src, key]);
  return s.key === key ? s : { key, list: [], state: s.state === 'gone' ? 'gone' : 'connecting' };
}

// From the bytes an antenna heard to a point in your sky, all of it on one page.
export function Signal() {
  const { data, error } = usePoll(readPlanes, 1000), about = usePoll(useCallback(() => readReception(1), []), 60000).data;
  const traced = useStore((s) => s.traced), [wanted, setWanted] = useState(null);
  const able = data?.sources.filter((s) => s.can.frames) ?? [], src = (able.find((s) => s.id === wanted) ?? able[0])?.id;
  const { list, state } = useFrames(traced, src);
  const [held, setHeld] = useState(null); // { list, id }: the list as it was when a message was chosen
  useEffect(() => setHeld(null), [traced, src]);
  const auto = useAuto(list, `${traced} ${src}`);
  if (!data) return <Asking error={error} />;
  if (!data.sources.some((s) => s.own)) return <NoReceiver />;
  if (!src) return <Nothing title="No raw messages">Your receiver only hands out finished planes so far. Give its source in config.json the address of its Beast output, for example “frames”: “tcp://raspberrypi:30005”, to see what they are made of.</Nothing>;

  const shown = held?.list ?? list, message = (held && shown.find((f) => f.id === held.id)) ?? auto, plane = data.planes.find((p) => p.hex === (traced ?? message?.icao));
  // The place comes from the message itself, or else from the last position of the same plane up to it.
  const from = message && (message.kind === 'position' ? message : latestPosition(shown.filter((f) => f.icao === message.icao && f.id <= message.id)) ?? latestPosition(shown.filter((f) => f.icao === message.icao)));
  const home = about?.home ?? null, place = from ? placeOf(shown, from, home) : null, sight = place?.how && home ? fromHome(home, place, about.skyline) : null;
  const later = held ? list.filter((f) => f.id > held.list.at(-1).id).length : 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6">
      <div className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-2">
        <Who plane={plane} hex={traced} one={held && message?.icao} />
        {able.length > 1 && <Pick label="Receiver" value={src} onChange={setWanted} options={able.map((s) => ({ key: s.id, name: s.id }))} />}
        <p role="status" className="ml-auto text-[13px] text-soft">{STATE[state] ?? (traced ? 'Every message of this plane, as it comes.' : 'A sample of all messages. Choose one to look into it.')}</p>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[340px_minmax(0,1fr)] gap-6 max-[1199px]:grid-cols-[290px_minmax(0,1fr)]">
        <Messages list={shown} on={message?.id} held={!!held} later={later} mixed={!traced} onPick={(f) => setHeld({ list: shown, id: f.id })} onResume={() => setHeld(null)} />
        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto">
          {!message ? <p className="m-auto max-w-[44ch] py-16 text-center text-sm leading-relaxed text-soft">{traced && plane == null ? 'Nobody hears this plane any more. Choose another one, or look at all of them.' : 'Waiting for a message. A plane in the air sends about six a second.'}</p> : <>
            <Message key={message.id} f={message} auto={!held} />
            <div className="grid grid-cols-3 gap-5 max-[1199px]:grid-cols-2">
              <Pair f={from} place={place} />
              <Ground home={home} place={place} sight={sight} plane={plane} />
              <Sky sight={sight} skyline={about?.skyline} place={place} hills={about?.horizon} />
            </div>
          </>}
        </div>
      </div>
    </div>
  );
}
const STATE = { connecting: 'Connecting to the receiver…', lost: 'The receiver does not hand out messages at the moment. Trying again.', gone: 'The server is not answering. Trying again.' };

// With nothing chosen: the newest position, changed only now and then so that it can be read.
function useAuto(list, key) {
  const kept = useRef({ key: null, f: null, at: 0 }), now = Date.now();
  if (kept.current.key !== key) kept.current = { key, f: null, at: 0 };
  const next = latestPosition(list) ?? list.at(-1), k = kept.current;
  if (next && (!k.f || now - k.at > RENEW_MS || (k.f.kind !== 'position' && next.kind === 'position'))) kept.current = { key, f: next, at: now };
  return kept.current.f;
}

// one: the plane of the message chosen among everybody's, to go on with only that one.
function Who({ plane, hex, one }) {
  if (!hex) return (
    <div className="flex items-center gap-3">
      <h2 className="font-heading text-xl font-semibold">Every plane</h2>
      {one && <button type="button" onClick={() => choose(one)} className="min-h-9 rounded-lg bg-tint px-3 text-[13px] hover:text-amber">Only {plane?.callsign ?? one.toUpperCase()}</button>}
    </div>
  );
  return (
    <div className="flex items-center gap-3">
      <h2 className="font-heading text-xl font-semibold">{plane?.callsign ?? hex.toUpperCase()}</h2>
      <p className="text-[13px] text-soft">{[plane?.type, plane?.registration, plane?.callsign && hex.toUpperCase()].filter(Boolean).join(' · ')}</p>
      <button type="button" onClick={() => choose(null)} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-tint px-3 text-[13px] hover:text-amber"><X aria-hidden="true" className="size-3.5" />Every plane</button>
    </div>
  );
}

const ROWS = 120;
function Messages({ list, on, held, later, mixed, onPick, onResume }) {
  const rows = list.slice(-ROWS).reverse();
  return (
    <section aria-label="Messages" className="flex min-h-0 flex-col">
      <div className="flex min-h-10 items-center justify-between gap-3 pb-2">
        <Heading>Messages</Heading>
        {held
          ? <button type="button" onClick={onResume} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-amber px-3 text-[13px] font-semibold text-on-amber"><Play aria-hidden="true" className="size-3.5" />Go on{later > 0 && `, ${later >= KEEP ? `over ${KEEP}` : later} new`}</button>
          : <p className="text-[13px] text-soft">newest first</p>}
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-line">
        {rows.map((f) => (
          <li key={f.id}>
            <button type="button" aria-pressed={f.id === on} onClick={() => onPick(f)}
              className={cx('grid w-full grid-cols-[auto_1fr_auto] gap-x-3 border-b border-[rgb(255_255_255/0.06)] px-2.5 py-1.5 text-left text-[13px] tabular-nums hover:bg-tint', f.id === on && 'bg-tint shadow-[inset_3px_0_0_var(--amber)]')}>
              <span className="text-soft">{clock(f.t)}</span><span className="truncate" title={f.says}>{f.says}</span><span className="text-soft">{f.level == null ? '' : f.level.toFixed(1)}</span>
              {mixed && <span className="col-start-2 font-mono text-xs text-soft">{f.icao?.toUpperCase()}</span>}
            </button>
          </li>
        ))}
        {!rows.length && <li className="p-6 text-center text-[13px] text-soft">Nothing yet.</li>}
      </ol>
    </section>
  );
}

// One message as what it is: bits, in groups, each part with what it says.
function Message({ f, auto }) {
  const [at, setAt] = useState(null), field = f.fields.find((x) => x.key === at) ?? null, n = f.long ? 112 : 56;
  const bits = useMemo(() => [...f.hex].flatMap((h) => [...parseInt(h, 16).toString(2).padStart(4, '0')]), [f.hex]);
  const of = (i) => f.fields.find((x) => i + 1 >= x.from && i + 1 <= x.to), groups = Object.keys(GROUPS).filter((g) => f.fields.some((x) => x.group === g));
  return (
    <section aria-label="One message">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <Heading note={`${KINDS[f.kind] ?? KINDS.other}, heard at ${clock(f.t)}${f.level == null ? '' : ` with ${f.level.toFixed(1)} dBFS`}${auto ? '. Changes every few seconds until you choose one.' : ''}`}>{f.says}</Heading>
        <p className="flex gap-x-4 text-[13px] text-soft">{groups.map((g) => <span key={g} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: COLOR[g] }} />{GROUPS[g]}</span>)}</p>
      </div>
      <div role="img" aria-label={`${n} bits, in hexadecimal ${f.hex.toUpperCase()}`} className="grid gap-y-2 rounded-xl bg-tint px-3 py-2.5 font-mono" style={{ gridTemplateColumns: 'repeat(56, minmax(0, 1fr))' }} onPointerLeave={() => setAt(null)}>
        {bits.map((b, i) => {
          const x = of(i), lit = x && x.key === at;
          return (
            <span key={i} onPointerEnter={() => setAt(x?.key ?? null)} className={cx('relative pt-3.5 text-center text-[13px] leading-5', !lit && at && 'opacity-45', i % 8 === 0 && i % 56 !== 0 && 'before:absolute before:top-3.5 before:bottom-0 before:-left-px before:w-px before:bg-line')}>
              {i % 8 === 0 && <span className="absolute top-0 left-0.5 text-[10px] leading-3 text-soft">{f.hex.slice(i / 4, i / 4 + 2).toUpperCase()}</span>}
              {b}<span className="block h-1" style={{ background: x ? COLOR[x.group] : 'transparent', marginLeft: x?.from === i + 1 ? 1 : 0, marginRight: x?.to === i + 1 ? 1 : 0 }} />
            </span>
          );
        })}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-1.5" onPointerLeave={() => setAt(null)}>
        {f.fields.filter((x) => !/^res\d?$/.test(x.key)).map((x) => (
          <li key={x.key}>
            <button type="button" aria-pressed={x.key === at} onPointerEnter={() => setAt(x.key)} onFocus={() => setAt(x.key)} onClick={() => setAt(x.key)}
              className="min-h-8 rounded-md border-l-[3px] bg-tint px-2 text-left text-[13px] aria-pressed:bg-[color-mix(in_srgb,var(--card),white_14%)]" style={{ borderColor: COLOR[x.group] }}>
              <span className="text-soft">{x.name} </span>{told(x)}
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="mt-2 min-h-10 text-[13px] leading-relaxed text-soft">{field
        ? <><span className="text-ink">{field.name}</span>, {field.from === field.to ? `bit ${field.from}` : `bits ${field.from} to ${field.to}`}, raw {typeof field.raw === 'number' ? number.format(field.raw) : field.raw}. {field.says}</>
        : `${n} bits, sent in ${f.long ? 112 : 56} millionths of a second. Point at a part to see what it is for.`}</p>
    </section>
  );
}
const told = (x) => (x.value == null ? 'not told' : typeof x.value === 'number' ? `${number.format(x.value)}${x.unit === 'deg' ? '°' : x.unit ? ` ${x.unit}` : ''}` : x.value);

const Step = ({ title, children }) => <section aria-label={title} className="flex min-w-0 flex-col gap-2"><Heading>{title}</Heading>{children}</section>;
const Text = ({ children }) => <p className="text-[13px] leading-relaxed text-soft">{children}</p>;

// Two positions, one even and one odd, are two rulers with different steps: only one place is on both.
function Pair({ f, place }) {
  if (!f) return <Step title="Two messages, one place"><Text>No position heard from this plane yet. It sends about two a second, if its equipment does.</Text></Step>;
  if (place.how !== 'pair') return (
    <Step title="One message, many places"><Text>
      {place.straddled ? 'Between the last even and the last odd one it crossed into another zone, so the two do not fit together.' : `A position is sent short, as even or odd in turn. No ${f.position.odd ? 'even' : 'odd'} one was heard within ${PAIR_MS / 1000} seconds of this.`} Alone it repeats every {f.position.odd ? '6.1' : '6'} degrees.
      {place.how === 'near' && ' The one closest to your antenna is taken.'}
    </Text></Step>
  );
  const r = rulers(place), apart = Math.abs(place.even.t - place.odd.t);
  return (
    <Step title="Two messages, one place">
      <Ruler name="Latitude" r={r.lat} /><Ruler name="Longitude" r={r.lon} />
      <Text>A position is sent short: only how far into a zone the plane is, not which zone. Even messages count in zones of {deg(r.lat.step.even, 1)}, odd ones in zones of {deg(r.lat.step.odd, 2)}, so only one place fits both. These two came {age(apart)} apart.</Text>
    </Step>
  );
}
function Ruler({ name, r }) {
  const [ref, width] = useWidth(), L = 34, W = Math.max(0, width - L - 4), x = (v) => L + ((v - r.from) / (r.to - r.from)) * W;
  return (
    <div ref={ref}>
      <p className="flex justify-between text-[13px]"><span className="text-soft">{name}</span><span className="font-medium tabular-nums">{deg(r.at)}</span></p>
      {width > 0 && (
        <svg width={width} height="46" className="block" role="img" aria-label={`${name}: ${r.even.length} places fit the even message and ${r.odd.length} the odd one, both fit only ${deg(r.at)}.`}>
          <rect x={x(r.at) - 4} y="1" width="8" height="32" rx="2" fill="var(--amber)" fillOpacity="0.35" />
          {[['even', 3], ['odd', 18]].map(([k, y]) => <g key={k}><text x="0" y={y + 7} dy="0.35em" fontSize="11" fill="var(--soft)">{k}</text>{r[k].map((v) => { const hit = Math.abs(v - r.at) < 0.1; return <line key={v} x1={x(v)} x2={x(v)} y1={y} y2={y + 13} stroke={hit ? 'var(--amber)' : 'var(--ink)'} strokeOpacity={hit ? 1 : 0.55} strokeWidth={hit ? 2.5 : 1.5} />; })}</g>)}
          {[r.from, (r.from + r.to) / 2, r.to].map((v, i) => <text key={v} x={x(v)} y="44" fontSize="11" textAnchor={['start', 'middle', 'end'][i]} fill="var(--soft)">{Math.round(v)}°</text>)}
        </svg>
      )}
    </div>
  );
}

// The place on the ground around home, north up.
const H = 190; // of this drawing and the next
function Ground({ home, place, sight, plane }) {
  if (!sight) return <Step title="From your home"><Text>{home ? 'This follows once there is a position.' : 'Asking the server where home is…'}</Text></Step>;
  const by = plane?.from ? plane.by[plane.from] : null, off = by?.lat == null ? null : distance(place, by);
  return (
    <Step title="From your home">
      <Around sight={sight} />
      <p className="text-[13px] tabular-nums">{deg(place.lat, 5)}, {deg(place.lon, 5)}: {km(sight.dist)} away towards {compass(sight.bearing)}, {Math.round(sight.bearing)}°</p>
      {off != null && <Text>On the map it is {metres(off)} from here: it has flown on since.</Text>}
    </Step>
  );
}
function Around({ sight }) {
  const [ref, width] = useWidth();
  const a = (sight.bearing * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a), pad = 24;
  // Home and the plane both fit, whichever way it is.
  const k = Math.min((width - 2 * pad) / Math.max(1, Math.abs(dx) * sight.dist * 1.6), (H - 2 * pad) / Math.max(1, Math.abs(dy) * sight.dist * 1.2), 60 / 1000);
  const cx0 = width / 2 - (dx * sight.dist * k) / 2, cy0 = H / 2 - (dy * sight.dist * k) / 2, px = cx0 + dx * sight.dist * k, py = cy0 + dy * sight.dist * k;
  const step = [1, 2, 5, 10, 20, 50, 100, 200].map((n) => n * 1000).find((s) => s * k > 34) ?? 200000, rings = Array.from({ length: 6 }, (_, i) => (i + 1) * step);
  const side = dy > 0 ? 1 : -1;
  return (
    <div ref={ref}>
      {width > 0 && (
        <svg width={width} height={H} className="block rounded-xl bg-tint" role="img" aria-label={`The plane is ${km(sight.dist)} from home towards ${compass(sight.bearing)}.`}>
          {rings.map((r) => <g key={r}><circle cx={cx0} cy={cy0} r={r * k} fill="none" stroke="var(--line)" strokeDasharray="3 5" /><text x={cx0 + 3} y={cy0 + side * r * k + (side > 0 ? -4 : 12)} fontSize="11" fill="var(--soft)">{r / 1000} km</text></g>)}
          <line x1={cx0} y1={cy0} x2={px} y2={py} stroke="var(--ink)" strokeOpacity="0.7" strokeWidth="1.5" />
          <circle cx={cx0} cy={cy0} r="5" fill="var(--amber)" stroke="var(--page)" strokeWidth="2" />
          <circle cx={px} cy={py} r="5" fill="var(--ink)" stroke="var(--page)" strokeWidth="2" />
          <text x={width - 10} y="18" textAnchor="end" fontSize="11" fill="var(--soft)">N ↑</text>
        </svg>
      )}
    </div>
  );
}

// The same place as you would see it: a piece of the horizon around it.
const WIDE = 60;
function Sky({ sight, skyline, place, hills }) {
  const s = sight?.sight;
  if (!s) return <Step title="In your sky"><Text>{sight ? 'The message says no altitude, so there is no height in the sky.' : 'This follows once there is a position.'}</Text></Step>;
  return (
    <Step title="In your sky">
      <Above s={s} hidden={sight.hidden} skyline={skyline} />
      <p className="text-[13px] tabular-nums">{number.format(place.altFt)} ft is {number.format(Math.round(sight.up / 10) * 10)} m above you. Seen over {km(sight.dist)} that is {s.el.toFixed(1)}° up.</p>
      <Text>{!skyline || hills !== 'ready' ? 'The hills are not known, so nothing is said about whether one is in the way.' : sight.hidden ? 'A hill or something near stands in front of it. You would not see it.' : 'Nothing known stands in front of it.'} The altitude is by air pressure and can be off by a hundred metres or more.</Text>
    </Step>
  );
}
function Above({ s, hidden, skyline }) {
  const [ref, width] = useWidth();
  const top = Math.min(90, Math.max(12, s.el * 1.35 + 3, ...(skyline ? [Math.max(...skyline) + 3] : []))), low = Math.min(-1, s.el - 1), ground = H - 22;
  const x = (d) => ((d + WIDE / 2) / WIDE) * width, y = (el) => ground - ((el - low) / (top - low)) * (ground - 6);
  const ridge = Array.from({ length: WIDE + 1 }, (_, i) => [i - WIDE / 2, skyline ? skyline[(Math.round(s.az) + i - WIDE / 2 + 360) % 360] : 0]);
  const path = ridge.map(([d, el], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)} ${y(el).toFixed(1)}`).join(''), points = Array.from({ length: 24 }, (_, i) => i * 15).map((az) => [az, ((az - s.az + 540) % 360) - 180]).filter(([, d]) => Math.abs(d) < WIDE / 2 - 2);
  return (
    <div ref={ref}>
      {width > 0 && (
        <svg width={width} height={H} className="block rounded-xl bg-tint" role="img" aria-label={`${s.el.toFixed(1)}° up towards ${compass(s.az)}${hidden ? ', behind the hills' : ''}.`}>
          <path d={`${path}V${ground}H0Z`} fill="var(--ink)" fillOpacity="0.14" /><path d={path} fill="none" stroke="var(--ink)" strokeOpacity="0.8" strokeWidth="1.5" />
          <line x1={x(0)} x2={x(0)} y1={y(0)} y2={y(s.el)} stroke="var(--amber)" strokeDasharray="3 4" />
          <circle cx={x(0)} cy={y(s.el)} r="5" fill={hidden ? 'var(--sheet)' : 'var(--ink)'} stroke={hidden ? 'var(--ink)' : 'var(--page)'} strokeWidth="2" />
          <text x={x(0) + 10} y={y(s.el)} dy="0.35em" fontSize="13" fill="var(--ink)">{s.el.toFixed(1)}° up</text>
          {points.map(([az, d]) => <text key={az} x={x(d)} y={H - 7} textAnchor="middle" fontSize="11" fill="var(--soft)">{az % 45 === 0 ? compass(az) : `${az}°`}</text>)}
        </svg>
      )}
    </div>
  );
}
