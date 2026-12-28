// Times and days in words, the same in the web app, the phone app and the server. By the clock and
// calendar of the device it runs on.
export const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAY_MS = 86400000;
const two = (n) => String(n).padStart(2, '0');

// "21:04"
export const hhmm = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
// "3:41", from seconds.
export const mmss = (s) => `${Math.floor(s / 60)}:${two(Math.floor(s % 60))}`;

// Midnight `back` days before the day of ms, or after it when negative.
export const midnight = (ms, back = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime(); };
export const daysAgo = (ms, now) => Math.round((midnight(now) - midnight(ms)) / DAY_MS); // days with a clock change have 23 or 25 hours

// "2026-12-08"
export const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const yearOf = (d, now) => (d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`);
// "Today", "Yesterday", "Tuesday, 8 December", with the year when it is another one.
export function dayName(ms, now) {
  const n = daysAgo(ms, now), d = new Date(ms);
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : `${WEEK[d.getDay()]}, ${d.getDate()} ${MONTH[d.getMonth()]}${yearOf(d, now)}`;
}
// "8 Dec", with the year when it is another one.
export const shortDate = (ms, now = Date.now()) => { const d = new Date(ms); return `${d.getDate()} ${MONTH[d.getMonth()].slice(0, 3)}${yearOf(d, now)}`; };
