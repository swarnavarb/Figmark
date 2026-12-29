import { confirmSentence } from '../components/Ask';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LISTING_DESCRIPTION_MAX, QUICK_FILL_NAME_MAX } from '@shared/listing-text';
import {
  CATEGORIES, canonicalCategory, conditionValueForTag, factsOf, pruneAttributes, specFor, type Attributes,
} from '@shared/catalog';
import { etaLabel } from '@shared/delivery-eta';
import { CategoryFields } from '../components/CategoryFields';
import { type Sourcing } from '@shared/enums';
import { QUICK_FILL_BACK } from '../components/QuickFillPicker';
import { LBox, OptionTiles } from '../components/ListingForm';
import { type PostTemplate } from '@shared/templates';
import { TermsFields, termsDraft, termsFromTemplate, termsProblem, termsToTemplate, type TermsDraft } from '../components/Buy';
import type { StoreAccess } from '@shared/stores';
import { ApiRequestError, api } from '../api';
import { EmptyState, ErrorNotice, Icon } from '../components/ui';
import { SkelRows } from '../components/PageSkeletons';

/* The shop console. Quick fills: details written once and used on many listings. */


/* ── Quick fill ─────────────────────────────────────────────────────────── */

/**
 * The stationery a shop lists from.
 *
 * A shop that sells Marvel Legends lists forty of them a month, and every one
 * has the same category, the same answers about it, the same tags and two
 * lines, and the same terms. Typing that forty times is how a listing screen
 * becomes a chore - and a chore is how a shop ends up with forty listings that
 * describe themselves forty different ways.
 *
 * Written here, in one place, and picked from a listing and from a live drop
 * alike. A quick fill is not a kind of listing and it is not attached to one:
 * it fills the form in and gets out of the way, and every field it touches
 * stays editable. Tracking is not part of it - an item follows the tracking of
 * the lot it travels in.
 */
export function TemplatesPanel({ store }: { store: StoreAccess }) {
  const [templates, setTemplates] = useState<PostTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // The one open for writing lives in the URL, so Add / edit on a listing or a
  // live drop can land straight on it: `edit=new`, or a template's id.
  const [params, setParams] = useSearchParams();
  const editId = params.get('edit');
  const setEditing = (id: string | null) => setParams((current) => {
    const copy = new URLSearchParams(current);
    if (id) copy.set('edit', id); else copy.delete('edit');
    return copy;
  }, { replace: true });
  /* Opened from a listing or a live drop, in this tab: done here steps back to
     it, where what was typed is kept and the new quick fill is one tap away. */
  const navigate = useNavigate();
  const cameFrom = params.get(QUICK_FILL_BACK) === '1'
    && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
  const done = () => { if (cameFrom) navigate(-1); else setEditing(null); };

  const load = useCallback(async () => {
    try {
      setTemplates((await api.templates(store.ownerId)).templates);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your quick fills.');
    }
  }, [store.ownerId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(template: PostTemplate) {
    if (!await confirmSentence(`Delete the quick fill "${template.name}"? Items already listed from it keep what it filled in.`)) return;
    setBusy(template.id);
    setError(null);
    try {
      await api.deleteTemplate(template.id, store.ownerId);
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not delete.');
    } finally {
      setBusy(null);
    }
  }

  // Only a first load that fails has nothing to show; a failed delete says so
  // above the list and leaves the list where it is.
  if (error && templates === null) return <ErrorNotice message={error} />;
  if (templates === null) return <SkelRows n={3} />;

  const editing = editId === 'new' ? 'new' : templates.find((row) => row.id === editId) ?? null;
  if (editing) {
    return (
      <TemplateForm
        key={editing === 'new' ? 'new' : editing.id}
        store={store}
        template={editing === 'new' ? null : editing}
        onCancel={done}
        onSaved={(saved) => {
          if (cameFrom) { navigate(-1); return; }
          // In the list at once: waiting for the re-read showed "No quick fills yet" for a few seconds.
          setTemplates((current) => current && [saved, ...current.filter((row) => row.id !== saved.id)]);
          setEditing(null);
          void load();
        }}
      />
    );
  }

  return (
    <div className="stack">
      {cameFrom && (
        <button type="button" className="btn btn--quiet btn--sm" style={{ justifySelf: 'start' }} onClick={() => navigate(-1)}>
          ← Back to what you were filling in
        </button>
      )}
      {error && <ErrorNotice message={error} />}
      <p className="muted" style={{ margin: 0 }}>
        Quick fill template helps you to list an item or setup a live drop instantly - you create and save the
        recurring texts to fill in the category, its details, tags, description, delivery time, terms, etc.
        Everything stays editable.
      </p>
      <button type="button" className="btn" style={{ justifySelf: 'start' }}
        onClick={() => setEditing('new')}>
        <Icon name="plus" size={15} /> Add Template
      </button>

      {templates.length === 0 ? (
        <EmptyState icon="⚡" title="No quick fills yet">
          Make one for the kind of thing you list most. The next item - or a whole live drop - starts
          half-written.
        </EmptyState>
      ) : (
        templates.map((template) => {
          const category = canonicalCategory(template.category);
          const facts = category ? factsOf({ category, condition: template.condition ?? '', attributes: template.attributes ?? {} }) : null;
          const eta = etaLabel(template.terms?.deliveryEta);
          return (
            <article key={template.id} className="tplcard">
              <div className="tplcard__top">
                <span className="tplcard__name">{template.name}</span>
                <span className="badge">{category ?? 'No category'}</span>
              </div>
              <span className="faint">
                {[
                  facts?.condition || null,
                  facts?.authenticity?.label ?? null,
                  ...(facts?.details.map((detail) => detail.value) ?? []),
                ].filter(Boolean).join(' · ') || 'Details asked on each item'}
              </span>
              <span className="faint">
                {[
                  template.defaultLotId || template.sourcing === 'import' ? 'Importing' : 'In hand',
                  eta ? `Arrives in ${eta}` : null,
                  template.tags.length > 0 ? template.tags.join(', ') : null,
                ].filter(Boolean).join(' · ')}
              </span>
              {template.description && <p className="tplcard__body">{template.description}</p>}
              <div className="tplcard__foot">
                <button type="button" className="btn btn--quiet btn--sm" onClick={() => setEditing(template.id)}>
                  Edit
                </button>
                <button type="button" className="btn btn--ghost btn--sm" disabled={busy === template.id}
                  onClick={() => void remove(template)}>
                  Delete
                </button>
              </div>
            </article>
          );
        })
      )}
    </div>
  );
}

/** The two answers to "where is it?", as the listing form asks them. */
const QUICK_FILL_WHERE: { id: Sourcing; icon: string; title: string; note: string }[] = [
  { id: 'in_hand', icon: '🏠', title: 'In hand', note: 'On your shelf, ready to ship' },
  { id: 'import', icon: '✈️', title: 'Importing', note: 'Coming in from abroad' },
];

/** Write one, or correct one. The same form either way, asking what the listing form asks. */
function TemplateForm({ store, template, onCancel, onSaved }: {
  store: StoreAccess;
  template: PostTemplate | null;
  onCancel: () => void;
  onSaved: (saved: PostTemplate) => void;
}) {
  const [name, setName] = useState(template?.name ?? '');
  const [category, setCategory] = useState(canonicalCategory(template?.category) ?? CATEGORIES[0]!);
  // The category's own answers; an older quick fill only knew a grade.
  const [attributes, setAttributes] = useState<Attributes>(() => {
    const start = canonicalCategory(template?.category) ?? CATEGORIES[0]!;
    if (template?.attributes && Object.keys(template.attributes).length > 0) return pruneAttributes(start, template.attributes);
    const legacy = conditionValueForTag(start, template?.condition);
    return legacy ? { condition: legacy } : {};
  });
  const [tags, setTags] = useState((template?.tags ?? []).join(', '));
  const [sourcing, setSourcing] = useState<Sourcing>(template?.defaultLotId ? 'import' : template?.sourcing ?? 'in_hand');
  const [description, setDescription] = useState(template?.description ?? '');
  /** Delivery time, stock and payment, shipping and offers, commission, expiry. */
  const [terms, setTerms] = useState<TermsDraft>(() => termsFromTemplate(termsDraft(), template?.terms));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* Opened from a listing or a live drop (or from Add Template above it), the
     form sits under the shop's header and figures: brought into view, rather
     than left below the fold with the page at its top. Those load in after it,
     pushing it down, so it is followed until they settle - and let go of the
     moment the person scrolls or types themselves. */
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    // The name first, without the browser's own jump fighting the scroll.
    form.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    const started = Date.now();
    let aimed = Number.NaN;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) window.removeEventListener(kind, stop);
    };
    const follow = () => {
      const top = form.getBoundingClientRect().top + window.scrollY;
      if (top !== aimed) {
        aimed = top;
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (Date.now() - started > 2500) { stop(); return; }
      frame = requestAnimationFrame(follow);
    };
    for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) {
      window.addEventListener(kind, stop, { passive: true, once: true });
    }
    frame = requestAnimationFrame(follow);
    return stop;
  }, []);

  // A delivery time is optional here, but one half-typed is not saved as nonsense.
  const etaIssue = terms.etaMin || terms.etaMax ? termsProblem(terms) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (etaIssue) return;
    setBusy(true);
    setError(null);
    try {
      const { template: saved } = await api.saveTemplate({
        ...(template ? { id: template.id } : {}),
        name: name.trim(),
        category,
        attributes,
        tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean),
        sourcing,
        description: description.trim(),
        // A quick fill never files its listings into a lot: their orders go in once placed.
        defaultLotId: null,
        // One buyer taking several is a live drop's question; kept as it was.
        terms: { ...termsToTemplate(terms), allowMultiple: template?.terms?.allowMultiple ?? false },
      }, store.ownerId);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="sellform tplform" onSubmit={submit}>
      <h2 style={{ margin: 0 }}>{template ? 'Edit quick fill' : 'New quick fill'}</h2>

      <LBox icon="⚡" title="Name" hint="What you pick it by on a listing or a live drop. Buyers never see it.">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Quick fill name" maxLength={QUICK_FILL_NAME_MAX}
          placeholder="Marvel Legends, sealed" required />
      </LBox>

      <LBox icon="🏷️" title="The item" hint="Anything left blank is asked on each item. Everything stays editable.">
        <div className="field" role="group" aria-label="Category">
          <span>Category</span>
          <div className="tags">
            {CATEGORIES.map((entry) => (
              <button key={entry} type="button" className={`tag${category === entry ? ' is-on' : ''}`}
                aria-pressed={category === entry}
                onClick={() => {
                  setCategory(entry);
                  setAttributes((current) => pruneAttributes(entry, current));
                }}>
                {entry}
              </button>
            ))}
          </div>
          <span className="field__hint">{specFor(category)?.blurb}</span>
        </div>
        <CategoryFields category={category} value={attributes} onChange={setAttributes} />
        <label className="field">
          <span>Description</span>
          <textarea value={description} maxLength={LISTING_DESCRIPTION_MAX} onChange={(e) => setDescription(e.target.value)} rows={3}
            placeholder={'Original Marvel Legends figure.\nShips in a double box.'} />
        </label>
        <label className="field">
          <span>Tags</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Marvel, Action figure, 1/12" />
        </label>
      </LBox>

      <LBox icon="🚚" title="Where is it?">
        <OptionTiles label="Where is it?" value={sourcing} onChange={setSourcing} options={QUICK_FILL_WHERE} />
        {sourcing === 'import' && (
          <span className="field__hint">Orders of these listings go into a lot once they are placed, from Orders.</span>
        )}
      </LBox>

      <TermsFields value={terms} onChange={setTerms} forTemplate />

      {error && <ErrorNotice message={error} />}
      {etaIssue && <p className="field__hint" role="status">{etaIssue}</p>}
      <div className="row">
        <button type="submit" className="btn" disabled={busy || !name.trim() || Boolean(etaIssue)}>
          {busy ? 'Saving…' : 'Save quick fill'}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
