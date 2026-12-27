import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import { store } from '../store.js';
import { cx } from './bits.jsx';

const closePanel = () => store.set({ panel: null, menuSection: null });

// A side drawer on desktop, the whole screen on a phone. Focus moves to its heading when it opens
// and back to whatever opened it when it closes; Escape closes it.
export function Panel({ title, wide, children, className, scroller, onClose = closePanel }) {
  const heading = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    heading.current?.focus({ preventScroll: true });
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [onClose]);
  // On a phone it covers everything, the bottom sheet (portaled to the body) included.
  const panel = (
    <div role="dialog" aria-modal={!wide} aria-labelledby="panel-title"
      className={cx('flex flex-col text-ink', wide ? 'glass-panel absolute inset-y-0 right-0 w-[420px] border-l border-line' : 'sheet fixed inset-0 z-20 safe-top', className)}>
      <header className={cx('flex items-center justify-between gap-3', wide ? 'px-[22px] pt-6 pb-2' : 'px-[18px] pt-5 pb-2')}>
        <h1 id="panel-title" ref={heading} tabIndex={-1} className={cx('font-semibold outline-none', wide ? 'text-2xl' : 'text-[28px]')}>{title}</h1>
        {wide
          ? <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-xl hover:bg-tint"><X className="size-5" /></button>
          : <button type="button" onClick={onClose} className="flex min-h-11 items-center gap-1.5 rounded-full border border-line px-4 text-sm"><ArrowLeft aria-hidden="true" className="size-4" />Back to the sky</button>}
      </header>
      <div ref={scroller} className={cx('min-h-0 flex-1 overflow-y-auto', wide ? 'px-[22px] pb-6' : 'safe-bottom px-[18px] pb-6')}>{children}</div>
    </div>
  );
  return wide ? panel : createPortal(panel, document.body);
}
