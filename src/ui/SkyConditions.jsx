import { useEffect, useMemo, useState } from 'react';
import { apiUrl } from '../api.js';
import { contrailOutlook, eveningLight } from '../sky-conditions.js';
import { skyNow } from '../clock.js';
import { useStore } from './hooks.js';
import { Eyebrow, cx } from './bits.jsx';

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const heightLabel = (m) => `${m / 1000} km`;

// The server's upper air forecast (server/upper-air.js), every half hour while shown. A server
// without the route answers 404: the same as switched off.
function useUpperAir() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetch(apiUrl('/api/upper-air', import.meta.env.VITE_API_URL), { signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.json() : { status: r.status === 404 ? 'off' : 'unavailable' }))
      .catch(() => ({ status: 'unavailable' }))
      .then((d) => alive && setData(d));
    load();
    const id = setInterval(load, 30 * 60000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return data;
}

// The sky after sunset, for Tonight: how long planes at each height catch the sun, and whether
// they draw contrails.
export function SkyConditions() {
  const home = useStore((s) => s.home), away = useStore((s) => !!s.where?.away);
  const minute = useStore(() => Math.floor(skyNow() / 60000));
  const light = useMemo(() => home && eveningLight(skyNow(), home.lat, home.lon, hhmm), [home, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!light) return null;
  return (
    <section aria-label="Sky after sunset" className="flex flex-col gap-3">
      <Eyebrow accent>Sky after sunset</Eyebrow>
      <p className="text-sm leading-relaxed text-soft">{light.line}</p>
      {light.sunset != null && <LitChart light={light} />}
      <Contrails away={away} minute={minute} />
    </section>
  );
}

// One bar per height, from sunset to when planes there pass into the Earth's shadow, over the
// fading afterglow (sunset to civil dusk to nautical dusk).
function LitChart({ light }) {
  const n = light.rows.length;
  const glow = `linear-gradient(to right, rgb(255 196 107 / 0.22), rgb(255 196 107 / 0.08) ${light.civil}%, transparent ${light.nautical}%)`;
  return (
    <figure className="m-0">
      <div aria-hidden="true" className="grid grid-cols-[2.75rem_1fr_3rem] items-center gap-x-2 gap-y-2 text-[13px] text-soft tabular-nums">
        <div className="relative col-start-2 h-full rounded-md" style={{ gridRow: `1 / span ${n}`, background: glow }}>
          {light.now != null && <div className="absolute inset-y-0 w-px bg-ink" style={{ left: `${light.now}%` }} />}
        </div>
        {light.rows.map((r, i) => (
          <div key={r.heightM} className="contents">
            <span className="col-start-1 text-right" style={{ gridRow: i + 1 }}>{heightLabel(r.heightM)}</span>
            <span className="col-start-2 flex h-5 items-center px-0.5" style={{ gridRow: i + 1 }}>
              <span className="h-1.5 rounded-full bg-amber" style={{ width: `${Math.max(r.width, 1.5)}%`, opacity: 0.55 + (0.45 * (i + 1)) / n }} />
            </span>
            <span className="col-start-3" style={{ gridRow: i + 1 }}>{r.until ? hhmm(r.until) : 'all night'}</span>
          </div>
        ))}
        <span className="col-start-2 flex justify-between text-xs" style={{ gridRow: n + 1 }}>
          <span>Sunset {hhmm(light.sunset)}</span><span>{hhmm(light.end)}</span>
        </span>
      </div>
      <figcaption className="sr-only">
        Planes in sunlight after sunset at {hhmm(light.sunset)}: {light.rows.map((r) => `${heightLabel(r.heightM)} up ${r.until ? `until ${hhmm(r.until)}` : 'all night'}`).join(', ')}.
      </figcaption>
    </figure>
  );
}

function Contrails({ away, minute }) {
  const data = useUpperAir();
  const outlook = useMemo(() => (data?.status === 'ok' ? contrailOutlook(data.hours, skyNow(), hhmm) : null), [data, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || data.status === 'off') return null;
  if (away) return <p className="text-[13px] text-soft">The contrail outlook is for home, so it is left out while you are away.</p>;
  if (!outlook) return <p className="text-[13px] text-soft">The contrail outlook is not available right now.</p>;
  return (
    <div className="flex flex-col gap-2 pt-1">
      <Eyebrow>Contrails</Eyebrow>
      <p className={cx('text-sm leading-relaxed', outlook.kind === 'lingering' ? 'text-amber' : 'text-ink')}>{outlook.headline}{outlook.later && ` ${outlook.later}`}</p>
      <ul className="flex flex-col gap-0.5 text-[13px] text-soft">
        {outlook.levels.map((l) => <li key={l.hPa}>{l.label}</li>)}
      </ul>
      <p className="text-xs text-soft">
        Estimated from the {hhmm(outlook.at)} forecast{data.stale ? ', not updated for a while' : ''}. Engines and the air vary, so take it as a guide. Weather data by <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a>.
      </p>
    </div>
  );
}
