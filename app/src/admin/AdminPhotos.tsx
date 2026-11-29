import { useCallback, useEffect, useRef, useState } from 'react';
import { useDialog } from '../components/ui';

/**
 * A listing's photos as thumbnails; a click opens them big, with the others a
 * step away (arrows, or ← →), and Escape or a click outside closes.
 */
export function AdminPhotos({ photos, title }: { photos: readonly string[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return <span className="faint">No photos.</span>;
  return (
    <>
      <div role="group" aria-label={`Photos of ${title}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {photos.map((url, at) => (
          <button key={url} type="button" onClick={() => setOpen(at)} aria-label={`Open photo ${at + 1} of ${photos.length}`}
            style={{ padding: 0, border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', width: 88, height: 88, background: 'var(--surface)', cursor: 'zoom-in' }}>
            <img src={url} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </button>
        ))}
      </div>
      {open !== null && <Viewer photos={photos} start={open} title={title} onClose={() => setOpen(null)} />}
    </>
  );
}

function Viewer({ photos, start, title, onClose }: { photos: readonly string[]; start: number; title: string; onClose: () => void }) {
  const [at, setAt] = useState(start);
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose);
  const step = useCallback((by: number) => setAt((now) => (now + by + photos.length) % photos.length), [photos.length]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') step(1);
      if (event.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [step]);
  const arrow = { position: 'absolute', top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: 22, border: 0, background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 22, cursor: 'pointer' } as const;
  return (
    <div ref={box} tabIndex={-1} className="modal" role="dialog" aria-modal="true" aria-label={`${title} - photo ${at + 1} of ${photos.length}`}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      style={{ background: 'rgba(0,0,0,0.85)' }}>
      <div style={{ position: 'relative', maxWidth: '94vw', maxHeight: '90vh', display: 'grid', gap: 8, justifyItems: 'center' }}>
        <img src={photos[at]} alt={`${title}, photo ${at + 1}`} style={{ maxWidth: '94vw', maxHeight: '82vh', objectFit: 'contain', borderRadius: 12 }} />
        <span style={{ color: '#fff' }}>{at + 1} / {photos.length} · <a href={photos[at]} target="_blank" rel="noreferrer" style={{ color: '#fff' }}>Open full size</a></span>
        {photos.length > 1 && (
          <>
            <button type="button" aria-label="Previous photo" onClick={() => step(-1)} style={{ ...arrow, left: 8 }}>‹</button>
            <button type="button" aria-label="Next photo" onClick={() => step(1)} style={{ ...arrow, right: 8 }}>›</button>
          </>
        )}
        <button type="button" aria-label="Close" onClick={onClose} style={{ ...arrow, top: 8, right: 8, transform: 'none' }}>×</button>
      </div>
    </div>
  );
}
