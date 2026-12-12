// Keep camera gestures on the canvas. A second finger zooms without rotating;
// cancellation, capture loss and app switches must never leave a drag active. A press that ends
// where it started is a tap (selecting a plane), not a drag.
// enabled(): whether gestures move the view; rotate(dx, dy): a drag (turn or pan); zoom(factor):
// > 1 zooms out; tap(x, y): canvas CSS px.
export function attachLookControls(canvas, { isHome: enabled, takeOver, rotate, zoom, tap }) {
  const controller = new AbortController();
  const points = new Map();
  let moved = false;
  let distance = 0;
  const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: controller.signal });
  const span = () => {
    const [a, b] = [...points.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const start = () => { if (!moved) { moved = true; takeOver(); } };
  const reset = () => {
    const ids = [...points.keys()];
    points.clear(); distance = 0; moved = false;
    for (const id of ids) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  };

  listen(canvas, 'pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (enabled()) canvas.setPointerCapture(e.pointerId);
    if (points.size > 1) { start(); distance = span(); }
  });
  listen(canvas, 'pointermove', (e) => {
    const point = points.get(e.pointerId);
    if (!point) return;
    const dx = e.clientX - point.x, dy = e.clientY - point.y;
    point.x = e.clientX; point.y = e.clientY;
    if (points.size > 1) {
      const next = span();
      if (enabled() && distance > 4 && next > 4) zoom(distance / next);
      distance = next;
      return;
    }
    if (Math.hypot(point.x - point.x0, point.y - point.y0) > 4) start();
    if (moved && enabled()) rotate(dx, dy);
  });
  const end = (e) => {
    const point = points.get(e.pointerId);
    if (e.type === 'pointerup' && point && !moved && points.size === 1 && tap) {
      const r = canvas.getBoundingClientRect();
      tap(e.clientX - r.left, e.clientY - r.top);
    }
    points.delete(e.pointerId);
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    distance = span();
    // Rebase the remaining finger after a pinch so its next move cannot jump.
    for (const point of points.values()) { point.x0 = point.x; point.y0 = point.y; }
    if (!points.size) moved = false;
  };
  listen(canvas, 'pointerup', end);
  listen(canvas, 'pointercancel', end);
  listen(canvas, 'lostpointercapture', end);
  listen(canvas.ownerDocument.defaultView, 'blur', reset);
  listen(canvas.ownerDocument, 'visibilitychange', reset);

  return {
    isInteracting: () => points.size > 0,
    dispose() { reset(); controller.abort(); },
  };
}
