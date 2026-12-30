import { clip } from '@shared/clip';
import { SELLER_TIER_LABELS } from '@shared/enums';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CATEGORIES } from '@shared/catalog';
import { checkUsername, suggestUsername, USERNAME_PROBLEMS } from '@shared/handles';
import { ALSO_SELLS_GROUPS, ALSO_SELLS_MAX, tagKey } from '@shared/shop-tags';
import { SHOP_NAME_MAX } from '@shared/storefront';
import type { SellerPaymentDetails, SellerProfile } from '@shared/models';
import { upiProblem } from '@shared/payments';
import { ApiRequestError, api, type StorefrontDraft } from '../api';
import { Avatar, ErrorNotice, Icon } from '../components/ui';
import { SkelCards } from '../components/PageSkeletons';
import { useSession } from '../session';
import { PictureField, TagInput } from '../components/PageFields';
import { useDraftUploads } from '../draft-uploads';

/* The shop console. Storefront: what buyers see of the shop, and how it is paid. */


/**
 * The handle a new shop is offered.
 *
 * Made from the same name the person's own handle was, so on its own it is
 * often that handle - already theirs - or another shop's of the same name,
 * and refused the moment the shop is saved. So the name is tried, then the
 * name with "_shop", then with a short tail, and the first one free is offered.
 */
/** A new shop's name: the owner's, as theirs. "Messi" opens "Messi's Shop". */
function shopNameFor(displayName: string): string {
  const name = displayName.trim() || 'My';
  return `${name}${/s$/i.test(name) ? "'" : "'s"} Shop`;
}

/**
 * Starter descriptions for a new shop: generic enough to keep, easy to replace.
 * One is picked at random per sign-up, so a page of new shops does not all
 * open with the same paragraph.
 */
const SHOP_BIOS: readonly ((shopName: string) => string)[] = [
  (n) => `Welcome to ${n}! New pieces go up regularly, each one checked and packed with care. `
    + 'Follow the shop to catch new drops first, and message us with any questions.',
  (n) => `Thanks for stopping by ${n}. Everything here is described honestly and shipped carefully. `
    + 'Follow along for new arrivals, and send a message if you are looking for something in particular.',
  (n) => `${n} is a small shop run by a collector, for collectors. Expect clear photos, careful packing `
    + 'and quick replies. Follow to see what comes in next.',
  (n) => `Welcome to ${n}. We list new finds often, pack every order with care and answer messages quickly. `
    + 'Follow the shop so you never miss a drop.',
  (n) => `Hi, and welcome to ${n}! Browse what is in stock, follow for new arrivals, and message us anytime. `
    + 'We are happy to help you find what you are after.',
];

/** A new shop's description: starter `pick`, naming the shop in full. */
function defaultShopBio(shopName: string, pick: number): string {
  return SHOP_BIOS[pick % SHOP_BIOS.length]!(shopName.trim() || 'our shop');
}

/** Short facts a shop often says about itself, offered as one-tap tags. */
const TAG_IDEAS = ['Ships weekly', 'Pre-orders open', 'Authentic only', 'Imports', 'Sealed boxes',
  'Custom painting', 'Bundles', ...CATEGORIES.slice(0, 4)];

/**
 * "Also sells": what else a shop stocks, picked from a fixed list rather than
 * typed, so every shop means the same thing by it. Tags say what the shop is
 * known for, in its own words; this says what else is on its shelves.
 *
 * Grouped by category; a category opens to the specific lines under it.
 * Anything already one of the shop's tags is not offered again.
 */
function AlsoSellsField({ value, tags, onChange }: { value: string[]; tags: string[]; onChange: (next: string[]) => void }) {
  const labelId = useId();
  const [find, setFind] = useState('');
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const tagged = new Set(tags.map(tagKey));
  const picked = new Set(value.map(tagKey));
  const full = value.length >= ALSO_SELLS_MAX;
  const toggle = (name: string) => onChange(picked.has(tagKey(name))
    ? value.filter((row) => tagKey(row) !== tagKey(name))
    : full ? value : [...value, name]);
  const q = tagKey(find);
  const chip = (name: string, main = false) => {
    const on = picked.has(tagKey(name));
    return (
      <button key={name} type="button" aria-pressed={on} disabled={!on && full}
        className={`alsopick__opt${main ? ' alsopick__opt--main' : ''}${on ? ' is-on' : ''}`} onClick={() => toggle(name)}>
        {on ? '✓ ' : '+ '}{name}
      </button>
    );
  };
  const groups = ALSO_SELLS_GROUPS
    .map((group) => ({
      ...group,
      options: [group.category, ...group.lines].filter((name) => !tagged.has(tagKey(name)) && (!q || tagKey(name).includes(q) || tagKey(group.category).includes(q))),
    }))
    .filter((group) => group.options.length > 0);
  return (
    <div className="field" role="group" aria-labelledby={labelId}>
      <span id={labelId}>Also sells</span>
      {value.length > 0 && (
        <div className="alsopick__picked" aria-label="Picked">
          {value.map((name) => (
            <button key={name} type="button" className="alsopick__opt is-on" onClick={() => toggle(name)} aria-label={`Remove ${name}`}>
              {name} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      <input className="alsopick__find" value={find} onChange={(e) => setFind(e.target.value)}
        placeholder="Find: plushies, LEGO, skincare…" aria-label="Find something to add" />
      <div className="alsopick">
        {groups.map((group) => {
          const count = [group.category, ...group.lines].filter((name) => picked.has(tagKey(name))).length;
          const open = Boolean(q) || openGroup === group.category;
          return (
            <div key={group.category} className={`alsopick__group${open ? ' is-open' : ''}`}>
              <button type="button" className="alsopick__head" aria-expanded={open}
                onClick={() => setOpenGroup(open && !q ? null : group.category)}>
                <span>{group.category}</span>
                {count > 0 && <b>{count}</b>}
                <span className="alsopick__caret" aria-hidden="true">▾</span>
              </button>
              {open && (
                <div className="alsopick__opts">
                  {group.options.map((name) => chip(name, name === group.category))}
                </div>
              )}
            </div>
          );
        })}
        {groups.length === 0 && <span className="faint">Nothing on the list matches. Say it in your tags instead.</span>}
      </div>
      <span className="field__hint">
        Other things you stock, beyond what your tags say you are known for. Used to suggest your shop to buyers
        who like them; the Data tab shows how each does.{' '}
        {full ? `${ALSO_SELLS_MAX} is the most. Remove one to pick another.` : `${ALSO_SELLS_MAX - value.length} left.`}
      </span>
    </div>
  );
}

/**
 * A handle for a shop nobody has named yet: the owner's own, plus "_shop".
 *
 * "@messi" opens "@messi_shop". A shop shares one namespace with people, so
 * the owner's handle itself is never offered; a taken one gets a short tail.
 */
async function shopHandleFor(own: string | null, displayName: string): Promise<string> {
  const base = (own || suggestUsername(displayName)).slice(0, 25).replace(/[._]+$/, '');
  const tries = [`${base}_shop`, `${base.slice(0, 20)}_shop_${Math.random().toString(36).slice(2, 6)}`];
  for (const handle of tries) {
    if (checkUsername(handle)) continue;
    const free = await api.usernameAvailable(handle).then((answer) => answer.available).catch(() => null);
    // Unknown is not a refusal: offer it, and the save says if it is taken.
    if (free !== false) return handle;
  }
  return tries[tries.length - 1]!;
}

/* ── Storefront ─────────────────────────────────────────────────────────── */

/** The walkthrough's steps, in order. */
const SHOP_STEPS = [
  { id: 'name', label: 'Name' },
  { id: 'photos', label: 'Photos' },
  { id: 'about', label: 'About' },
  { id: 'payment', label: 'Payment' },
  { id: 'review', label: 'Review' },
] as const;
type ShopStep = (typeof SHOP_STEPS)[number]['id'];

/**
 * Design the storefront.
 *
 * A name, a picture, what you sell, and one link. The single link is the point:
 * a row of them is a link farm, one is a front door.
 *
 * Opening a shop is a walkthrough - one thing per screen, with a timeline of
 * what is done and what is still to come - and editing one later is the same
 * fields on a single form. Pictures are uploaded, never linked: a linked
 * picture can change, vanish or track whoever opens the shop.
 */
export function StorefrontEditor({ onSaved, wizard = false }: { onSaved?: () => void | Promise<void>; wizard?: boolean } = {}) {
  const { user } = useSession();
  const [draft, setDraft] = useState<StorefrontDraft | null>(null);
  const [saved, setSaved] = useState<SellerProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<ShopStep>('name');
  /** The draft as last loaded or saved, to tell whether anything is unsaved. */
  const [baseline, setBaseline] = useState('');
  /** Pictures picked here and not saved are deleted when this closes. */
  const pictures = useDraftUploads();
  /** Which starter description this sign-up got. */
  const [bioPick] = useState(() => Math.floor(Math.random() * SHOP_BIOS.length));
  /** The furthest step reached, so the timeline can say what is done. */
  const [reached, setReached] = useState(0);
  /** Whether the shop username is free, asked a moment after typing stops. */
  const [handleFree, setHandleFree] = useState<{ name: string; free: boolean | null } | null>(null);
  const location = useLocation();
  const loaded = draft !== null;

  // Edit shop (from the shop's page) lands on these settings, scrolled to
  // rather than left under the Sell home - once the form is in, so the page
  // is tall enough to scroll that far.
  // A "+ Cover" or "+ Bio" from the figures above lands on its own section.
  const focus = new URLSearchParams(location.search).get('focus');
  useEffect(() => {
    if (wizard || !loaded || !focus) return;
    const node = document.getElementById(`sfsec-${focus}`);
    if (!node) return;
    requestAnimationFrame(() => {
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      node.classList.remove('is-flash');
      void node.offsetWidth;
      node.classList.add('is-flash');
    });
  }, [wizard, loaded, focus, location.key]);

  useEffect(() => {
    if (wizard || !loaded || location.hash !== '#settings') return;
    requestAnimationFrame(() => document.getElementById('settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [wizard, loaded, location.hash, location.key]);

  useEffect(() => {
    void api
      .storefront()
      .then(async (result) => {
        const fresh = !result.storefront;
        const shopName = shopNameFor(result.displayName);
        const handle = result.storefront?.username ?? await shopHandleFor(user?.username ?? null, result.displayName);
        setSaved(result.storefront);
        const first: StorefrontDraft = {
          storefrontName: result.storefront?.storefrontName ?? shopName,
          username: handle,
          // A new shop starts with words it can keep or replace, not a blank box.
          bio: result.storefront?.bio ?? (fresh ? defaultShopBio(shopName, bioPick) : ''),
          dispatchRegion: result.storefront?.dispatchRegion ?? '',
          photoUrl: result.storefront?.photoUrl ?? '',
          link: result.storefront?.link ?? '',
          payment: result.storefront?.payment ?? null,
          coverUrl: result.storefront?.coverUrl ?? '',
          tags: result.storefront?.tags ?? [],
          alsoSells: result.storefront?.alsoSells ?? [],
        };
        setDraft(first);
        setBaseline(JSON.stringify(first));
        // Where the shop dispatches from, guessed on the server from the
        // connection - never by asking the browser for a location.
        if (!result.storefront?.dispatchRegion) {
          const guess = await api.regionGuess().then((answer) => answer.region).catch(() => null);
          if (guess) setDraft((now) => (now && !now.dispatchRegion ? { ...now, dispatchRegion: guess } : now));
        }
      })
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load your storefront.'),
      );
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const handle = draft?.username ?? '';
  const handleProblem = draft ? checkUsername(handle) : null;
  const handleIsSaved = handle === (saved?.username ?? null);
  useEffect(() => {
    if (!handle || handleProblem || handleIsSaved) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.usernameAvailable(handle, controller.signal)
        .then((answer) => setHandleFree({ name: handle, free: answer.available }))
        .catch(() => { if (!controller.signal.aborted) setHandleFree({ name: handle, free: null }); });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [handle, handleProblem, handleIsSaved]);

  // Only a failed load stands in for the form; a failed save is said beside
  // Save, with everything typed still there to fix.
  if (error && !draft) return <ErrorNotice message={error} />;
  if (!draft) return <SkelCards n={3} h={120} mark={false} chips={0} />;

  const set = <K extends keyof StorefrontDraft>(key: K, value: StorefrontDraft[K]) => {
    // The starter description names the shop; while it is still untouched it
    // follows a rename, so "Monsoon Minis" never welcomes people to "Nisha's Shop".
    // Compared on the trimmed name, so a space typed mid-name ("Axis C…")
    // does not freeze the description at the first word.
    const untouchedBio = key === 'storefrontName' && draft.bio === defaultShopBio(draft.storefrontName ?? '', bioPick);
    setDraft({
      ...draft,
      [key]: value,
      ...(untouchedBio ? { bio: defaultShopBio(String(value), bioPick) } : {}),
    });
  };

  /** One payment field at a time, without losing the others already typed. */
  const setPayment = (key: keyof SellerPaymentDetails, value: string) =>
    setDraft({ ...draft, payment: { ...(draft.payment ?? {}), [key]: value } });

  // Unknown is not a refusal: the save checks again.
  const handleTaken = !handleIsSaved && handleFree?.name === handle && handleFree.free === false;
  const handleChecking = !handleIsSaved && !handleProblem && handleFree?.name !== handle;
  const nameReady = Boolean(draft.storefrontName?.trim()) && !handleProblem && !handleTaken;

  async function save() {
    setBusy(true);
    setFlash(null);
    setError(null);
    try {
      const result = await api.saveStorefront(draft!);
      setSaved(result.storefront);
      setBaseline(JSON.stringify(draft));
      setFlash('Saved');
      await onSaved?.();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save your storefront.');
      // A clash on the handle is fixed on the first screen.
      if (wizard && err instanceof ApiRequestError && err.code === 'username_taken') setStep('name');
    } finally {
      setBusy(false);
    }
  }

  const name = draft.storefrontName?.trim() || user?.displayName || 'Your storefront';
  const hasPayment = Boolean(draft.payment?.upiId?.trim() || draft.payment?.accountNumber?.trim() || draft.payment?.qrUrl);
  const tags = draft.tags ?? [];
  const city = draft.dispatchRegion?.split(',')[0]?.trim();
  const tagIdeas = [...(city ? [`Ships from ${city}`] : []), ...TAG_IDEAS];

  const nameFields = (
    <>
      <label className="field">
        <span>Storefront name *</span>
        <input value={draft.storefrontName ?? ''} onChange={(e) => set('storefrontName', clip(e.target.value, SHOP_NAME_MAX))}
          placeholder="Kaiju Imports" maxLength={Math.max(SHOP_NAME_MAX, saved?.storefrontName.length ?? 0)} required />
        <span className="field__hint">
          What buyers see instead of your own name. {(draft.storefrontName ?? '').length}/{SHOP_NAME_MAX}
        </span>
      </label>

      {/* The shop's own address, not the owner's: a shop is followed,
          linked to and messaged as itself, and the person behind it keeps a
          separate handle of their own. */}
      <label className="field">
        <span>Shop username *</span>
        <input value={handle} onChange={(e) => set('username', e.target.value.toLowerCase())}
          placeholder="kaiju_imports" autoCapitalize="off" autoCorrect="off" spellCheck={false} required
          aria-invalid={Boolean(handleProblem) || handleTaken} />
        <span className="field__hint" aria-live="polite">
          {handleProblem
            ? USERNAME_PROBLEMS[handleProblem]
            : handleTaken
              ? <>@{handle} is already taken. Try another.</>
              : (
                <>
                  {handleChecking ? 'Checking… ' : !handleIsSaved && handleFree?.free ? <>@{handle} is free. </> : null}
                  Your shop lives at <code>/{handle}</code> and is messaged at <code>@{handle}</code>.
                  This is the shop's, not yours —{' '}
                  {user?.username
                    ? <>you are <code>@{user.username}</code>.</>
                    : <Link to="/me?tab=settings">pick your own username</Link>}
                </>
              )}
        </span>
      </label>
    </>
  );

  const photoFields = (
    <>
      <PictureField uploads={pictures} label="Shop photo" shape="square" value={draft.photoUrl ?? ''}
        onChange={(url) => set('photoUrl', url)}
        hint="Your logo, or a photo of your shelf. Square works best." />
      <PictureField uploads={pictures} label="Banner" shape="wide" value={draft.coverUrl ?? ''}
        onChange={(url) => set('coverUrl', url)}
        hint="The wide band behind your shop's name." />
    </>
  );

  const aboutFields = (
    <>
      <label className="field">
        <span>Description</span>
        <textarea value={draft.bio ?? ''} onChange={(e) => set('bio', e.target.value)}
          placeholder="What you sell, where you import from, how often you run a lot." rows={4} />
      </label>

      <TagInput value={tags} onChange={(next) => set('tags', next)} ideas={tagIdeas}
        hint="Shown on your shop, and how buyers find you in search and on tag pages. Mix what you sell (Gunpla, Nendoroid) with how you work (Ships weekly)."
        fullHint="Six tags is the most a shop shows. Remove one (×) to add another." />

      <AlsoSellsField value={draft.alsoSells ?? []} tags={tags} onChange={(next) => set('alsoSells', next)} />

      <div className="field-row">
        <label className="field">
          <span>Dispatch region</span>
          <input value={draft.dispatchRegion ?? ''} maxLength={80}
            onChange={(e) => set('dispatchRegion', e.target.value)}
            placeholder="Mumbai, MH" />
        </label>
        <label className="field">
          <span>Link</span>
          <input value={draft.link ?? ''} onChange={(e) => set('link', e.target.value)}
            placeholder="instagram.com/yourshop" inputMode="url" />
          <span className="field__hint">One only. Instagram, a group, a price list.</span>
        </label>
      </div>
    </>
  );

  const paymentFields = (
    <fieldset className="fieldset">
      <legend>How buyers pay you directly</legend>
      <p className="faint" style={{ marginTop: 0 }}>
        Shown only to somebody checking out an order with you, never on the storefront. Without
        at least one of these, buyers cannot buy from you directly at all. Figmark does not move
        this money and cannot check the account exists, so send yourself ₹1 to test it.
      </p>
      <label className="field">
        <span>UPI ID</span>
        <input value={draft.payment?.upiId ?? ''}
          onChange={(e) => setPayment('upiId', e.target.value)}
          aria-invalid={upiProblem(draft.payment?.upiId) ? true : undefined}
          inputMode="email" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          placeholder="yourshop@okhdfcbank" />
        {upiProblem(draft.payment?.upiId)
          ? <span className="field__error" role="alert">{upiProblem(draft.payment?.upiId)}</span>
          : <span className="field__hint">Copy it exactly as your UPI app shows it. Figmark checks it reads as a real UPI ID, not that the account exists.</span>}
      </label>
      <PictureField uploads={pictures} label="UPI QR code" shape="qr" value={draft.payment?.qrUrl ?? ''}
        onChange={(url) => setPayment('qrUrl', url)}
        hint="A screenshot of the QR from your UPI app. Buyers scan it at checkout." />
      <div className="field-row">
        <label className="field">
          <span>Account name</span>
          <input value={draft.payment?.accountName ?? ''}
            onChange={(e) => setPayment('accountName', e.target.value)} />
        </label>
        <label className="field">
          <span>Account number</span>
          <input value={draft.payment?.accountNumber ?? ''}
            onChange={(e) => setPayment('accountNumber', e.target.value)} />
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>IFSC</span>
          <input value={draft.payment?.ifsc ?? ''}
            onChange={(e) => setPayment('ifsc', e.target.value.toUpperCase())} />
        </label>
        <label className="field">
          <span>Anything else they should do</span>
          <input value={draft.payment?.instructions ?? ''}
            onChange={(e) => setPayment('instructions', e.target.value)}
            placeholder="Quote the order number in the note" />
        </label>
      </div>
    </fieldset>
  );

  const preview = (
    <div className="sfcard">
      <div className="sfcard__cover">
        {draft.coverUrl && <img loading="lazy" decoding="async" src={draft.coverUrl} alt="" />}
      </div>
      <div className="sfcard__body">
        <span className="sfcard__avatar">
          {draft.photoUrl ? (
            <img loading="lazy" decoding="async" src={draft.photoUrl} alt=""
              onError={(e) => ((e.currentTarget.style.display = 'none'))} />
          ) : (
            <Avatar name={name} size={64} />
          )}
        </span>
        <div>
          <div className="sfcard__name">{name}</div>
          <div className="sfcard__handle">@{handle}{draft.dispatchRegion ? <> · {draft.dispatchRegion}</> : null}</div>
        </div>
        <p className={`sfcard__bio${draft.bio ? '' : ' is-empty'}`}>
          {draft.bio || 'No description yet — buyers use this to decide whether to follow you.'}
        </p>
        {tags.length > 0 && (
          <div className="sfcard__tags">
            {tags.map((tag) => <span key={tag}>{tag}</span>)}
          </div>
        )}
        {(draft.alsoSells ?? []).length > 0 && (
          <span className="sfcard__also">Also sells {(draft.alsoSells ?? []).join(' · ')}</span>
        )}
        <div className="sfcard__meta">
          <span className="sfcard__tier">{SELLER_TIER_LABELS[saved?.tier ?? 'unverified']}</span>
          <span>{saved?.followerCount ?? 0} {saved?.followerCount === 1 ? 'follower' : 'followers'}</span>
          {draft.link && <span className="sfcard__link">{draft.link.replace(/^https?:\/\//, '')}</span>}
        </div>
      </div>
    </div>
  );

  if (!wizard) {
    const dirty = JSON.stringify(draft) !== baseline;
    return (
      <div className="sfset">
        <form className="sfset__form" onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}>
          <SettingsSection id="name" title="Name" note="How buyers find and follow you.">
            {nameFields}
          </SettingsSection>
          <SettingsSection id="photos" title="Photos" note="Your shop photo and the banner behind it.">
            {photoFields}
          </SettingsSection>
          <SettingsSection id="about" title="About" note="What you sell, in a few lines and tags.">
            {aboutFields}
          </SettingsSection>
          <SettingsSection id="paid" title="Getting paid" note="Only shown to a buyer paying you directly.">
            {paymentFields}
          </SettingsSection>

          <div className={`sfset__bar${dirty ? ' is-dirty' : ''}`}>
            <span className="sfset__state" role="status">
              {error ? null : dirty
                ? <><i aria-hidden="true" /> Unsaved changes</>
                : flash
                  ? <><Icon name="check" size={14} /> {flash}</>
                  : 'All changes saved'}
            </span>
            {error && <ErrorNotice message={error} />}
            <button type="submit" className="btn" disabled={busy || !nameReady || !dirty}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>

        <aside className="sfset__aside">
          <span className="sfset__eyebrow">Preview</span>
          {preview}
        </aside>
      </div>
    );
  }

  const index = SHOP_STEPS.findIndex((row) => row.id === step);
  const go = (to: number) => {
    setError(null);
    setStep(SHOP_STEPS[to]!.id);
    setReached((was) => Math.max(was, to));
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  // A step counts as done once it has been left behind going forward.
  const doneAt = (at: number) => at < reached && at !== index;
  /** An optional step with nothing filled in: passed, but not done. */
  const emptyAt = (id: ShopStep) => (id === 'photos' && !draft.photoUrl && !draft.coverUrl)
    || (id === 'about' && !draft.bio?.trim() && tags.length === 0 && !(draft.alsoSells ?? []).length && !draft.dispatchRegion?.trim() && !draft.link?.trim())
    || (id === 'payment' && !hasPayment);
  const optionalEmpty = emptyAt(step);

  return (
    <div className="sfwiz">
      <ol className="sfwiz__line" aria-label="Storefront set-up">
        {SHOP_STEPS.map((row, at) => {
          const state = at === index ? 'on' : !doneAt(at) ? 'todo' : emptyAt(row.id) ? 'skipped' : 'done';
          return (
            <li key={row.id} className={`sfwiz__step is-${state}`}>
              <button type="button" className="sfwiz__jump" disabled={at > reached || (at > 0 && !nameReady)}
                aria-current={at === index ? 'step' : undefined} onClick={() => go(at)}>
                <span className="sfwiz__dot" aria-hidden="true">{state === 'done' ? '✓' : state === 'skipped' ? '–' : at + 1}</span>
                <span className="sfwiz__label">{row.label}</span>
                <span className="sfwiz__state">
                  {{ done: 'Done', skipped: 'Skipped', on: 'Now', todo: 'Pending' }[state]}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <form className="form card card--pad sfwiz__card" onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (index < SHOP_STEPS.length - 1) {
          if (index === 0 && !nameReady) return;
          go(index + 1);
        } else void save();
      }}>
        <p className="sfwiz__count">Step {index + 1} of {SHOP_STEPS.length}</p>
        {step === 'name' && (
          <>
            <h2 className="sfwiz__title">Name your shop</h2>
            <p className="muted sfwiz__lede">What buyers will follow, and the handle they find you at.</p>
            {nameFields}
          </>
        )}
        {step === 'photos' && (
          <>
            <h2 className="sfwiz__title">Add your photos</h2>
            <p className="muted sfwiz__lede">Upload from your phone or computer. You can skip this and add them later.</p>
            {photoFields}
          </>
        )}
        {step === 'about' && (
          <>
            <h2 className="sfwiz__title">Tell buyers about it</h2>
            <p className="muted sfwiz__lede">A few lines and facts so people know whether to follow you. All optional.</p>
            {aboutFields}
          </>
        )}
        {step === 'payment' && (
          <>
            <h2 className="sfwiz__title">How you get paid</h2>
            <p className="muted sfwiz__lede">Optional now, but buyers cannot pay you directly until one of these is filled.</p>
            {paymentFields}
          </>
        )}
        {step === 'review' && (
          <>
            <h2 className="sfwiz__title">Check and open</h2>
            <p className="muted sfwiz__lede">This is how buyers will see your shop. Everything can be changed later.</p>
            {preview}
            {!hasPayment && (
              <p className="notice">No payment details yet — add them from Shop settings before your first sale.</p>
            )}
          </>
        )}

        {error && <ErrorNotice message={error} />}

        <div className="sfwiz__nav">
          {index > 0 && (
            <button type="button" className="btn btn--quiet" onClick={() => go(index - 1)}>
              <Icon name="back" size={14} /> Back
            </button>
          )}
          <button type="submit" className="btn btn--lg sfwiz__next"
            disabled={busy || (index === 0 && (!nameReady || handleChecking))}>
            {index === SHOP_STEPS.length - 1
              ? (busy ? 'Opening…' : 'Open my storefront')
              : optionalEmpty ? 'Skip for now' : 'Next'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** One titled block of Shop settings: a quiet heading, then its fields. */
function SettingsSection({ id, title, note, children }: { id?: string; title: string; note: string; children: ReactNode }) {
  return (
    <section className="sfsec" id={id ? `sfsec-${id}` : undefined}>
      <header className="sfsec__head">
        <h3 className="sfsec__title">{title}</h3>
        <p className="sfsec__note">{note}</p>
      </header>
      <div className="sfsec__body">{children}</div>
    </section>
  );
}
