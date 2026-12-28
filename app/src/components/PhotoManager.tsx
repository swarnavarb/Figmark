import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { ApiRequestError, api, type PhotoDraft } from '../api';
import { Icon } from './Icon';
import { compressImage } from '../imageCompress';

/**
 * Every picture goes through here before it leaves the browser: compressed to
 * 70-90 KB, keeping the smaller of the original and the compressed one. The
 * work is in `imageCompress.ts`; the name stays because a dozen places call it.
 */
export const shrink = (file: Blob): Promise<string> => compressImage(file);

/**
 * The photos on a listing: add, delete, reorder, and pick the one that leads.
 *
 * Order is the whole feature. The first photo is what the buy page shows and
 * what somebody decides on in half a second, so "which one is first" is a
 * decision a seller makes deliberately - by dragging on a pointer, or with the
 * arrows, which are the only ones that work on a phone.
 */
export function PhotoManager({ photos, onChange, label = 'Item photos', keep = [] }: {
  photos: PhotoDraft[];
  onChange: (next: PhotoDraft[]) => void;
  /** Null inside a box that already says what this is. */
  label?: string | null;
  /** Photos that can be moved but not deleted - an item somebody has bought keeps its photos. */
  keep?: readonly string[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Picked and on their way: shown at once from the phone's own copy, each until it lands. */
  const [pending, setPending] = useState<{ key: string; preview: string }[]>([]);
  /** The photos as last committed, so each upload adds to the one before it rather than to a stale list. */
  const latest = useRef(photos);
  latest.current = photos;
  const [dragging, setDragging] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Photos uploaded here and not yet saved with the listing: safe to throw away. */
  const fresh = useRef(new Set<string>());

  /** Exactly one primary, always: the first unless somebody said otherwise. */
  const commit = (next: PhotoDraft[]) => {
    const chosen = next.findIndex((photo) => photo.isPrimary);
    const primary = chosen >= 0 ? chosen : 0;
    const settled = next.map((photo, index) => ({ ...photo, isPrimary: index === primary }));
    latest.current = settled;
    onChange(settled);
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= photos.length || from === to) return;
    const next = [...photos];
    const [taken] = next.splice(from, 1);
    next.splice(to, 0, taken!);
    commit(next);
  };

  /*
   * Each photo is shown the moment it is picked and joins the listing the
   * moment it lands. Adding them all at the end meant nothing showed until
   * the last had uploaded, and one failure part-way lost every photo before
   * it - uploaded, but never added.
   */
  async function add(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    // Cleared so choosing the same file twice still fires a change.
    if (fileInput.current) fileInput.current.value = '';
    if (files.length === 0) return;
    const room = Math.max(0, 6 - photos.length);
    const taking = files.slice(0, room);
    const skipped = files.length - taking.length;
    setBusy(true);
    setError(null);
    const queued = taking.map((file, index) => ({ key: `${Date.now()}-${index}`, preview: URL.createObjectURL(file), file }));
    setPending(queued.map(({ key, preview }) => ({ key, preview })));
    let failed = 0;
    for (const item of queued) {
      try {
        const stored = await api.uploadPhoto(await shrink(item.file));
        fresh.current.add(stored.url);
        commit([...latest.current, { ...stored, isPrimary: false }]);
      } catch (err) {
        failed += 1;
        setError(err instanceof ApiRequestError ? err.message : 'That photo did not upload.');
      } finally {
        URL.revokeObjectURL(item.preview);
        setPending((now) => now.filter((row) => row.key !== item.key));
      }
    }
    setBusy(false);
    if (failed > 0 && failed < queued.length) {
      setError(`${failed} of ${queued.length} photos did not upload - the rest are in. Try those again.`);
    } else if (failed === 0 && skipped > 0) {
      setError(`Only six photos fit - ${skipped} not added.`);
    }
  }

  const onDrop = (event: DragEvent, index: number) => {
    event.preventDefault();
    if (dragging !== null) move(dragging, index);
    setDragging(null);
  };

  return (
    <div className="field">
      {label && <span>{label}</span>}
      <div className="photos">
        {photos.map((photo, index) => (
          <figure
            key={photo.url}
            className={`photo${photo.isPrimary ? ' is-primary' : ''}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => onDrop(event, index)}
            draggable
            onDragStart={() => setDragging(index)}
            onDragEnd={() => setDragging(null)}
          >
            <img loading="lazy" decoding="async" src={photo.url} alt={`Item photo ${index + 1}`} />
            {photo.isPrimary && <figcaption>Main</figcaption>}
            <div className="photo__acts">
              <button type="button" className="iconbtn" aria-label={`Move photo ${index + 1} left`}
                disabled={index === 0} onClick={() => move(index, index - 1)}><Icon name="left" size={13} /></button>
              <button type="button" className="iconbtn" aria-label={`Make photo ${index + 1} the main one`}
                onClick={() => commit(photos.map((row, i) => ({ ...row, isPrimary: i === index })))}><Icon name="star" size={13} /></button>
              <button type="button" className="iconbtn" aria-label={`Move photo ${index + 1} right`}
                disabled={index === photos.length - 1} onClick={() => move(index, index + 1)}><Icon name="right" size={13} /></button>
              {!keep.includes(photo.url) && <button type="button" className="iconbtn iconbtn--danger" aria-label={`Delete photo ${index + 1}`}
                onClick={() => {
                  // One picked in this session and never saved is deleted from storage
                  // at once; one already on the listing stays until it is saved without it.
                  if (fresh.current.delete(photo.url)) void api.discardPhoto(photo.url);
                  commit(photos.filter((_, i) => i !== index));
                }}><Icon name="close" size={13} /></button>}
            </div>
          </figure>
        ))}

        {pending.map((row) => (
          <figure key={row.key} className="photo photo--sending" aria-label="Uploading photo">
            <img src={row.preview} alt="" loading="lazy" decoding="async" />
            <span className="photo__ring" aria-hidden="true" />
          </figure>
        ))}

        {photos.length + pending.length < 6 && (
          <button type="button" className="photo photo--add" disabled={busy}
            onClick={() => fileInput.current?.click()}>
            <span aria-hidden="true">{busy ? '…' : '+'}</span>
            <span className="photo__addlabel">{busy ? 'Uploading' : 'Upload'}</span>
          </button>
        )}
      </div>

      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(event) => void add(event)} />
      <span className="field__hint">
        Up to six. The first leads.
      </span>
      {error && <span className="field__hint" style={{ color: 'var(--danger)' }}>{error}</span>}
    </div>
  );
}
