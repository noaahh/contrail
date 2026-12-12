// The time the sky is drawn for: the sun, the sky colours and the theme. Normally now. Adding
// `?at=21:30` (today, local time) or `?at=2026-06-21T21:30` to the address previews another
// time of day. Aircraft always fly in real time.
export function clockOffset(search = globalThis.location?.search ?? '', now = Date.now()) {
  const at = new URLSearchParams(search).get('at');
  if (!at) return 0;
  const hm = /^(\d{1,2}):(\d{2})$/.exec(at);
  const t = hm ? new Date(now).setHours(+hm[1], +hm[2], 0, 0) : Date.parse(at);
  return Number.isFinite(t) ? t - now : 0;
}

export const CLOCK_OFFSET_MS = clockOffset();
export const skyNow = () => Date.now() + CLOCK_OFFSET_MS;
