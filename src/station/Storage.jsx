import { useCallback, useState } from 'react';
import { compactTracks, deleteTracks, readTrackUsage } from '../api.js';
import { AGES, bytesWords, COARSE, OLDER, paceOf } from '../../core/tracks.js';
import { FT } from '../../core/geo.js';
import { midnight, shortDate } from '../../core/time.js';
import { number } from '../../core/words.js';
import { Button } from '../ui/bits.jsx';
import { Asking, Heading, Nothing, Pick, usePoll } from './parts.jsx';

const count = (n) => `${number.format(n)} track${n === 1 ? '' : 's'}`;

// How much the ways of planes take, and making room: with fewer points, or without the old ones.
export function Storage() {
  const [days, setDays] = useState(90), [round, setRound] = useState(0), before = midnight(Date.now(), days);
  const load = useCallback(() => readTrackUsage(before).then((r) => ({ ...r, before, round })), [before, round]); // a finished job asks again at once
  const { data, error } = usePoll(load, 10000);
  if (!data) return <Asking error={error} />;
  const all = data.ages.reduce((s, a) => ({ tracks: s.tracks + a.tracks, points: s.points + a.points }), { tracks: 0, points: 0 }), pace = paceOf(data);
  if (!all.tracks) return <Nothing title="No tracks yet">Contrail records the way of every plane its sources report. The first ones are here a minute after a plane was seen.</Nothing>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
      <div className="flex max-w-[860px] flex-col gap-8">
        <section aria-label="In all">
          <p className="font-heading text-3xl font-semibold tabular-nums">{bytesWords(data.disk)}</p>
          <p className="mt-1 text-[15px] leading-relaxed text-soft">{count(all.tracks)} with {number.format(all.points)} points, the oldest from {shortDate(data.oldest)}. They are kept until you delete them here.{pace && ` At the pace of the last days, a year adds about ${bytesWords(pace)}.`}</p>
          {error && <p role="status" className="mt-1 text-[13px] text-[#ff917d]">The server is not answering, these numbers are from before.</p>}
        </section>
        <Ages ages={data.ages} />
        <Room days={days} setDays={setDays} older={data.before === before && data.round === round ? data.older : null} before={before} onDone={() => setRound((n) => n + 1)} />
        <p className="max-w-[72ch] text-[13px] leading-relaxed text-soft">Passes, the logbook, reception and health are not touched by this. The heatmap of where flights went stays as well, also when their tracks are deleted: it only has the number of flights over each place, and takes {bytesWords(data.heat)}. A public network is only asked while somebody has Contrail open, so its tracks have holes. A receiver of your own is always recorded.</p>
      </div>
    </div>
  );
}

function Ages({ ages }) {
  const max = Math.max(1, ...ages.map((a) => a.bytes));
  return (
    <section aria-label="By age">
      <Heading>By age</Heading>
      <table className="mt-2 w-full border-collapse text-[13px] tabular-nums">
        <thead className="text-soft"><tr>{['Age', 'Tracks', 'Points', 'Compacted', 'Size', ''].map((h, i) => <th key={i} scope={h ? 'col' : undefined} className={`h-8 px-2 font-medium first:pl-0 ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
        <tbody>{ages.map((a, i) => (
          <tr key={a.key} className="h-9 border-t border-[rgb(255_255_255/0.08)]">
            <th scope="row" className="pr-2 text-left font-normal">{AGES[i].name}</th>
            <td className="px-2 text-right">{number.format(a.tracks)}</td><td className="px-2 text-right">{number.format(a.points)}</td>
            <td className="px-2 text-right">{!a.tracks || !a.compacted ? '–' : a.compacted === a.tracks ? 'all' : number.format(a.compacted)}</td>
            <td className="px-2 text-right">{bytesWords(a.bytes)}</td>
            <td className="w-[30%] pl-2"><span aria-hidden="true" className="block h-2.5 rounded-[2px] bg-[var(--theirs)]" style={{ width: a.bytes ? `max(2px, ${(a.bytes / max) * 100}%)` : 0 }} /></td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

// older: what there is from before `before`, null while asking.
function Room({ days, setDays, older, before, onDone }) {
  const [sure, setSure] = useState(false), [job, setJob] = useState(null); // job: { words, busy }
  const run = async (ask, doing, done) => {
    let n = 0;
    setSure(false);
    setJob({ words: `${doing}…`, busy: true });
    try {
      for (let more = true; more;) {
        const r = await ask(before);
        n += r.tracks; more = r.more;
        if (more) setJob({ words: `${doing}: ${count(n)} so far`, busy: true });
      }
      setJob({ words: `${done} ${count(n)}.` });
    } catch (e) { setJob({ words: `It stopped after ${count(n)}: ${e.message}. What was done stays done.` }); }
    onDone();
  };
  const busy = job?.busy, wait = !older || busy, day = shortDate(before);
  return (
    <section aria-label="Make room" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Heading>Make room</Heading>
        <Pick label="Tracks older than" value={days} options={OLDER} onChange={(v) => { setDays(+v); setSure(false); setJob(null); }} />
      </div>
      <div className="grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
        <div className="flex flex-col items-start gap-3 rounded-xl bg-tint p-4">
          <h3 className="text-[15px] font-semibold">Keep them with less detail</h3>
          <p className="text-[13px] leading-relaxed text-soft">Every flight stays, drawn with fewer points: up to {COARSE.across} m beside where it was and {Math.round((COARSE.alt * FT) / 10) * 10} m too high or low. The points taken out do not come back.</p>
          <p className="text-[13px] tabular-nums">{!older ? 'Counting…' : !older.tracks ? `None from before ${day}.` : !older.fine ? `All ${count(older.tracks)} from before ${day} are compacted already.` : `${count(older.fine)} from before ${day}, frees about ${bytesWords(older.saves)}.`}</p>
          <Button variant="outline" className="mt-auto" disabled={wait || !older.fine} onClick={() => run(compactTracks, 'Compacting', 'Compacted')}>Compact</Button>
        </div>
        <div className="flex flex-col items-start gap-3 rounded-xl bg-tint p-4">
          <h3 className="text-[15px] font-semibold">Delete them</h3>
          <p className="text-[13px] leading-relaxed text-soft">The passes over home stay in the Archive, but their way can no longer be shown.</p>
          <p className="text-[13px] tabular-nums">{!older ? 'Counting…' : older.tracks ? `${count(older.tracks)} from before ${day}, ${bytesWords(older.bytes)}.` : `None from before ${day}.`}</p>
          {sure && !wait
            ? <div role="alertdialog" aria-label="Delete for good" className="mt-auto flex flex-col gap-2">
              <p className="text-[13px]">Delete {count(older.tracks)} for good? There is no way back.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => run(deleteTracks, 'Deleting', 'Deleted')} className="min-h-11 rounded-xl bg-[#d9533f] px-4 text-sm font-semibold text-white hover:brightness-110">Delete {count(older.tracks)}</button>
                <Button variant="outline" autoFocus onClick={() => setSure(false)}>Keep them</Button>
              </div>
            </div>
            : <Button variant="outline" className="mt-auto" disabled={wait || !older.tracks} onClick={() => { setSure(true); setJob(null); }}>Delete…</Button>}
        </div>
      </div>
      <p role="status" className="min-h-5 text-[13px] text-ink tabular-nums">{job?.words}</p>
    </section>
  );
}
