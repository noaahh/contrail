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
