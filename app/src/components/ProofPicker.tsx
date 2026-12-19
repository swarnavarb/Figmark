import { useState } from 'react';
import { ApiRequestError } from '../api';
import { shrink } from './PhotoManager';
import { useDraftUploads } from '../draft-uploads';
import { Lightbox } from './SocialPost';

/**
 * Attach a screenshot of a transfer.
 *
 * Shrunk on the phone and uploaded to the photo store straight away, so what
 * the refund carries is the photo's address rather than the image itself -
 * an order can have several refunds, and a record holding every screenshot
 * inline would run out of room.
 */
export function ProofPicker({ value, onChange }: {
  value: string | null;
  onChange: (url: string | null) => void;
}) {
  const uploads = useDraftUploads();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      if (value) uploads.discard(value);
      onChange((await uploads.upload(await shrink(file))).url);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That screenshot did not upload.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="proofpick">
      {value ? (
        <div className="proofpick__done">
          <button type="button" className="proofpick__view" onClick={() => setViewing(true)} aria-label="View the screenshot">
            <img decoding="async" src={value} alt="Transfer screenshot" className="proofpick__img" />
          </button>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => { uploads.discard(value); onChange(null); }}>Remove</button>
        </div>
      ) : (
        <label className={`proofpick__add${busy ? ' is-busy' : ''}`}>
          <input type="file" accept="image/*" disabled={busy}
            onChange={(event) => void pick(event.target.files?.[0])} />
          <span>{busy ? 'Uploading…' : '📎 Attach screenshot'}</span>
        </label>
      )}
      {viewing && value && <Lightbox photos={[value]} start={0} plain onClose={() => setViewing(false)} />}
      {error && <span className="field__hint" style={{ color: 'var(--danger-text)' }}>{error}</span>}
    </div>
  );
}
