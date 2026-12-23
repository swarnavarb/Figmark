import '../styles/ProBadge.css';


/* ── The badge ───────────────────────────────────────────────────────────── */

/** PRO beside a store's name: slanted, striped, in motion. */
export function ProBadge({ size = 'sm', title = 'Pro store' }: { size?: 'sm' | 'md'; title?: string }) {
  return (
    <span className={`probadge-sport probadge-sport--${size}`} role="img" title={title} aria-label={title}>
      <span aria-hidden="true">PRO</span>
    </span>
  );
}
