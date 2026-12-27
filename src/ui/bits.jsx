// Small shared pieces: buttons and section headings in the app's one style.
export const cx = (...c) => c.filter(Boolean).join(' ');

// variant: 'glass' (on the sky), 'amber' (the one main action), 'outline', 'plain'
const VARIANTS = {
  glass: 'glass text-ink hover:bg-[color-mix(in_srgb,var(--card),white_8%)] aria-pressed:ring-1 aria-pressed:ring-amber',
  amber: 'bg-amber text-on-amber font-semibold hover:brightness-105',
  outline: 'border border-line text-ink hover:bg-tint',
  plain: 'text-ink hover:bg-tint',
};
export function Button({ variant = 'glass', className, children, ...rest }) {
  return (
    <button type="button" className={cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm transition-colors disabled:opacity-50', VARIANTS[variant], className)} {...rest}>
      {children}
    </button>
  );
}

export function Eyebrow({ children, className, accent = false }) {
  return <p className={cx('text-xs font-medium tracking-[0.1em] uppercase', accent ? 'text-amber' : 'text-soft', className)}>{children}</p>;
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
