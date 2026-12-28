// AbortSignal helpers for browsers without AbortSignal.any (Safari < 17.4) or AbortSignal.timeout.
export function anySignal(signals) {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
  const controller = new AbortController();
  const abort = (s) => {
    for (const x of signals) x.removeEventListener('abort', onAbort);
    controller.abort(s.reason);
  };
  function onAbort() { abort(this); }
  for (const s of signals) {
    if (s.aborted) { controller.abort(s.reason); return controller.signal; }
  }
  for (const s of signals) s.addEventListener('abort', onAbort, { once: true });
  return controller.signal;
}

export function timeoutSignal(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  const id = setTimeout(() => {
    const err = typeof DOMException === 'function'
      ? new DOMException('The operation timed out.', 'TimeoutError')
      : Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' });
    controller.abort(err);
  }, ms);
  controller.signal.addEventListener('abort', () => clearTimeout(id), { once: true });
  return controller.signal;
}
