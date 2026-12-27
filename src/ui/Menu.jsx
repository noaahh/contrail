import { memo, useEffect, useRef, useState } from 'react';
import { Footprints } from 'lucide-react';
import { actions, setSetting, store } from '../store.js';
import { APP_NAME, DESCRIPTION, TAGLINE } from '../brand.js';
import { conditionsSummary } from '../conditions.js';
import { placeName } from '../../core/names.js';
import { compassPossible } from '../orientation.js';
import { touch, useStore } from './hooks.js';
import { Button, Eyebrow, cx } from './bits.jsx';
import { Panel } from './Panel.jsx';
import { WhereYouStand } from './Place.jsx';
import { Landmarks } from './Landmarks.jsx';

// Everything that is not the sky: settings, your receiver, airports and weather, about.
export function Menu({ wide }) {
  const section = useStore((s) => s.menuSection);
  const body = useRef(null);
  useEffect(() => { if (section) body.current?.querySelector(`#menu-${section}`)?.scrollIntoView({ block: 'start' }); }, [section]);
  return (
    <Panel title="Menu" wide={wide}>
      <div ref={body} className="flex flex-col gap-8 pt-2">
        <Button variant="outline" className="justify-start" onClick={() => store.set({ panel: 'outside', menuSection: null })}>
          <Footprints aria-hidden="true" className="size-4 text-amber" />Go outside and find planes
        </Button>
        <Status />
        <Section id="place" title="Where you stand"><WhereYouStand /><Landmarks /></Section>
        <Settings />
        <Weather />
        <OwnReceiver />
        <About />
      </div>
    </Panel>
  );
}

function Section({ id, title, children }) {
  return (
    <section id={`menu-${id}`} aria-labelledby={`menu-${id}-h`} className="scroll-mt-2">
      <Eyebrow accent className="mb-3"><span id={`menu-${id}-h`}>{title}</span></Eyebrow>
      {children}
    </section>
  );
}

function Status() {
  const s = useStore((x) => x.status), feedError = useStore((x) => x.feedError), horizon = useStore((x) => x.horizon);
  const example = useStore((x) => x.exampleLocation && !x.settings.place);
  const lines = [
    s ? `${s.count || 'No'} aircraft within ${s.radiusNm} nm, updated ${s.age < 3 ? 'just now' : `${s.age} s ago`}.` : feedError ? `The aircraft feed is not answering (${feedError}). Trying again.` : 'Waiting for the first aircraft.',
    horizon === 'flat' && 'The hills around you could not be loaded, so the horizon is drawn flat. It tries again on the next visit.',
    horizon === 'none' && 'No elevation source is configured, so the horizon is drawn flat.',
    example && 'You are looking at the sky over the example location. Choose where you stand below, and set home in config.json (see the README).',
  ].filter(Boolean);
  return <Section id="status" title="Right now">{lines.map((l) => <p key={l} className="mt-1 text-sm text-soft first:mt-0">{l}</p>)}</Section>;
}

export function Switch({ label, hint, checked, onChange, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center justify-between gap-4 rounded-xl py-2 text-left disabled:opacity-50">
      <span><span className="block text-[15px] text-ink">{label}</span>{hint && <span className="block text-[13px] text-soft">{hint}</span>}</span>
      <span aria-hidden="true" className={cx('relative h-7 w-12 shrink-0 rounded-full border transition-colors', checked ? 'border-amber bg-amber' : 'border-line bg-tint')}>
        <span className={cx('absolute top-0.5 size-5.5 rounded-full transition-all', checked ? 'left-[22px] bg-on-amber' : 'left-0.5 bg-ink')} />
      </span>
    </button>
  );
}

function Settings() {
  const s = useStore((x) => x.settings);
  const [compassNote, setCompassNote] = useState(null);
  const turnCompass = async (on) => {
    setCompassNote(null);
    const ok = await actions.setOrientation?.(on);
    if (on && !ok) setCompassNote(compassPossible() ? 'The compass was not allowed. Your browser settings can change that.' : 'The phone compass needs the app opened over HTTPS.');
  };
  return (
    <Section id="settings" title="Settings">
      <div className="flex flex-col gap-1">
        <Switch label="Watch the next plane when idle" hint="Left alone, the view turns slowly to the next plane over you." checked={s.ambient} onChange={(v) => setSetting('ambient', v)} />
        <label className="flex min-h-11 items-center justify-between gap-4 py-2">
          <span><span className="block text-[15px]">Count passes from</span><span className="block text-[13px] text-soft">Lower ones hide behind trees and roofs.</span></span>
          <select value={s.minElev} onChange={(e) => setSetting('minElev', +e.target.value)}
            className="min-h-11 rounded-xl border border-line bg-tint px-3 text-sm text-ink">
            {[0, 10, 20, 30, 45].map((v) => <option key={v} value={v} className="bg-[#0b111c]">{v}° up</option>)}
          </select>
        </label>
        <Switch label="Low power" hint="Fewer frames and pixels, for an older phone or a long evening." checked={s.lowPower} onChange={(v) => setSetting('lowPower', v)} />
        {touch && <Switch label="Look around with the phone" hint="Point the phone at the sky and the view follows." checked={s.orient} onChange={turnCompass} />}
        {compassNote && <p className="text-[13px] text-amber">{compassNote}</p>}
        {touch && s.orient && (
          <label className="flex min-h-11 items-center justify-between gap-4 py-2">
            <span><span className="block text-[15px]">Compass correction</span><span className="block text-[13px] text-soft">If planes sit to one side of where you point.</span></span>
            <span className="flex items-center gap-2">
              <input type="range" min="-30" max="30" value={s.headingOffset} className="w-28 accent-amber" aria-label="Compass correction in degrees"
                onChange={(e) => setSetting('headingOffset', +e.target.value)} />
              <span className="w-10 text-right text-sm tabular-nums">{s.headingOffset}°</span>
            </span>
          </label>
        )}
      </div>
    </Section>
  );
}

const visKm = (v) => (v == null ? null : String(v).endsWith('+') ? `${Math.round(parseFloat(v) * 1.609)} km or more` : `${(v * 1.609).toFixed(1)} km`);

function Weather() {
  const airports = useStore((s) => s.airports);
  const summary = useStore((s) => conditionsSummary(s.airports));
  return (
    <Section id="weather" title="Airports and weather">
      {summary && <p className="mb-4 text-[15px] leading-relaxed">{summary}</p>}
      {!airports.length && <p className="mb-4 text-sm text-soft">No airports near you are set up, so there are no runways or airport weather to show.</p>}
      <div className="flex flex-col gap-5">{airports.map((ap) => <AirportStatus key={ap.icao} ap={ap} />)}</div>
    </Section>
  );
}

const AirportStatus = memo(function AirportStatus({ ap }) {
  const m = ap.metar, active = ap.landing[0]?.id;
  const runways = (list) => list.map((x) => x.id).join(', ');
  const wind = m && (m.wspd ? `${m.wdir === 'VRB' ? 'variable' : `${m.wdir}°`} ${m.wspd} kt${m.wgst ? ` gusting ${m.wgst}` : ''}` : 'calm');
  return (
    <article className="rounded-xl bg-tint p-3.5 text-sm">
      <h3 className="flex items-baseline justify-between gap-2 text-base font-semibold">{placeName(ap.name)} <span className="text-xs font-normal text-soft">{ap.icao}{m?.cat ? ` · ${m.cat}` : ''}</span></h3>
      <p className="mt-1">
        {ap.landing.length ? `Landing on ${runways(ap.landing)}` : 'No landings seen in the last 15 minutes'}
        {ap.departing.length > 0 && `, departing from ${runways(ap.departing)}`}{ap.concept ? ` (${ap.concept})` : ''}.
      </p>
      {m && <>
        <p className="mt-1 text-soft">{[`Wind ${wind}`, visKm(m.visib) && `visibility ${visKm(m.visib)}`, m.wx, `${m.temp}°C`, `QNH ${m.qnh}`].filter(Boolean).join(' · ')}</p>
        {ap.wind?.some((w) => w.head != null) && (
          <ul className="mt-2 flex flex-wrap gap-1.5 text-xs" aria-label="Wind on each runway">
            {ap.wind.map((w) => (
              <li key={w.id} className={cx('rounded-lg border px-2 py-1', w.id === active ? 'border-amber text-amber' : 'border-line text-soft')}>
                {w.id}: {w.head >= 0 ? `headwind ${w.head}` : `tailwind ${-w.head}`}, cross {w.cross} kt
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 font-mono text-[11px] break-all text-soft">{m.raw}</p>
      </>}
    </article>
  );
});

function OwnReceiver() {
  const r = useStore((s) => s.status?.receiver);
  if (!r) return null;
  const max = Math.max(...r.coverage, 1), c = 56;
  const pts = r.coverage.map((d, i) => {
    const a = ((i + 0.5) * 30 - 90) * Math.PI / 180, k = (d / max) * (c - 6);
    return `${c + Math.cos(a) * k},${c + Math.sin(a) * k}`;
  }).join(' ');
  return (
    <Section id="receiver" title="Your receiver">
      <div className="flex items-center gap-5">
        <svg viewBox={`0 0 ${c * 2} ${c * 2}`} className="size-28 shrink-0" role="img" aria-label={`Coverage by direction, furthest ${(max / 1000).toFixed(0)} km`}>
          <circle cx={c} cy={c} r={c - 6} fill="none" stroke="var(--line)" />
          <polygon points={pts} fill="rgb(255 196 107 / 0.2)" stroke="var(--amber)" />
          <text x={c} y="11" textAnchor="middle" fill="var(--soft)" fontSize="10">N</text>
        </svg>
        <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1 text-sm">
          <dt className="text-soft">Hearing</dt><dd>{r.count} aircraft</dd>
          <dt className="text-soft">Messages</dt><dd>{r.msgRate == null ? 'unknown' : `${Math.round(r.msgRate)} a second`}</dd>
          <dt className="text-soft">Furthest</dt><dd>{(max / 1000).toFixed(0)} km</dd>
          <dt className="text-soft">Last data</dt><dd>{r.age == null ? 'never' : `${r.age} s ago`}</dd>
        </dl>
      </div>
    </Section>
  );
}

function About() {
  return (
    <Section id="about" title="About">
      <p className="font-heading text-xl font-semibold">{APP_NAME}</p>
      <p className="text-[15px] text-soft">{TAGLINE} {DESCRIPTION}</p>
      <p className="mt-3 text-[13px] leading-relaxed text-soft">
        Aircraft positions from adsb.lol and your own receiver, if you have one. Routes and photos from adsbdb.
        Airports from OurAirports, weather from aviationweather.gov.
        Hills from <a className="underline underline-offset-2" href="https://mapterhorn.com/attribution" target="_blank" rel="noreferrer">Mapterhorn</a> elevation data. Stars from the Yale Bright Star Catalogue (5th edition).
        The map: OpenFreeMap, © OpenMapTiles, data from OpenStreetMap contributors. Type set in Inter and Space Grotesk.
      </p>
    </Section>
  );
}
