import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { SaleRow } from '../api';
import { lineCount, type OrderLine } from '@shared/pieces';
import type { RegionBox } from '@shared/models';
import { Lightbox } from './SocialPost';
import { Icon, Modal, useDialog } from './ui';

/**
 * How many things a group of orders comes to, and the list of them.
 *
 * An order count says how many checkouts; a seller packing a parcel wants to
 * know how many pieces go in it. The count opens the pieces themselves, under
 * each customer's name, each with a small picture: the photo the seller or
 * their crew took of that order when there is one, otherwise the piece cut
 * out of the listing's photo - a lot's shelf shot shows forty figures, and
 * the line should show the one it is about.
 */

/** The lines one order carries; orders from before lines were sent are the item itself. */
export function linesOf(row: SaleRow): OrderLine[] {
  return row.lines?.length ? row.lines : [{ title: row.itemName, box: null, quantity: row.quantity }];
}

/** Pieces across these orders. */
export function pieceCount(rows: readonly SaleRow[]): number {
  return rows.reduce((total, row) => total + lineCount(linesOf(row)), 0);
}

export const pcs = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

/** An order's short reference, as the packing slip prints it: the last eight of its id. */
export const orderCode = (id: string) => `#${id.slice(-8).toUpperCase()}`;

/** The order's reference as a small chip, for beside a title. */
export function OrderCode({ id, className = '' }: { id: string; className?: string }) {
  return <span className={`ordercode ${className}`.trim()} title="Order reference">{orderCode(id)}</span>;
}

/** The size a picture shows at once it has loaded, for cutting a box out of it. */
function useNatural(url: string | null): { width: number; height: number } | null {
  const [size, setSize] = useState<{ url: string; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!url) return;
    let gone = false;
    const image = new Image();
    image.onload = () => { if (!gone) setSize({ url, width: image.naturalWidth, height: image.naturalHeight }); };
    image.src = url;
    return () => { gone = true; };
  }, [url]);
  return size && size.url === url ? size : null;
}

/**
 * One part of a photo, drawn by placing the whole picture behind a window
 * the size of the part - no canvas, so photos from another origin crop too.
 * `fit` cover fills the window (a thumbnail); contain keeps all of the part
 * within width × height (full screen).
 */
function Crop({ url, box, width, height, fit, alt }: {
  url: string;
  box: RegionBox;
  width: number;
  height: number;
  fit: 'cover' | 'contain';
  alt: string;
}) {
  const natural = useNatural(url);
  const [x, y, w, h] = box;
  if (!natural) return <span className="oitems__crop is-loading" style={{ width, height }} role="img" aria-label={alt} />;
  const partW = w * natural.width;
  const partH = h * natural.height;
  const scale = fit === 'cover' ? Math.max(width / partW, height / partH) : Math.min(width / partW, height / partH);
  const frameW = fit === 'cover' ? width : partW * scale;
  const frameH = fit === 'cover' ? height : partH * scale;
  const image: CSSProperties = {
    width: natural.width * scale,
    height: natural.height * scale,
    left: -x * natural.width * scale + (frameW - partW * scale) / 2,
    top: -y * natural.height * scale + (frameH - partH * scale) / 2,
  };
  return (
    <span className="oitems__crop" style={{ width: frameW, height: frameH }} role="img" aria-label={alt}>
      <img src={url} alt="" style={image} draggable={false} />
    </span>
  );
}

/** A cut-out piece filling the screen. */
function CropLightbox({ url, box, title, onClose }: { url: string; box: RegionBox; title: string; onClose: () => void }) {
  const [view, setView] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [whole, setWhole] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  useDialog(shell, onClose);
  useEffect(() => {
    const resize = () => setView({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  return createPortal(
    <div ref={shell} className="lightbox oitems__lightbox" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
      onClick={(event) => event.target === event.currentTarget && onClose()}>
      <button type="button" className="lightbox__close" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
      {whole
        ? <img className="lightbox__img" src={url} alt={`The whole photo ${title} is in`} />
        : <Crop url={url} box={box} width={view.width - 24} height={view.height - 160} fit="contain" alt={title} />}
      <div className="oitems__lightcap">
        <b>{title}</b>
        <button type="button" className="linkbtn" onClick={() => setWhole(!whole)}>{whole ? 'Show just this piece' : 'See the whole photo'}</button>
      </div>
    </div>,
    document.body,
  );
}

type Open = { kind: 'photos'; urls: string[]; title: string; origin: DOMRect } | { kind: 'crop'; url: string; box: RegionBox; title: string };

/** A small picture of one line: tapping it opens it full screen. */
function LineThumb({ row, line, onOpen }: { row: SaleRow; line: OrderLine; onOpen: (open: Open) => void }) {
  const lines = linesOf(row);
  /* Photos the seller or crew took are of this very order: on a one-line order they are the line. */
  const taken = lines.length === 1 ? row.photos : [];
  const label = `Open ${line.title} full screen`;
  if (taken.length > 0) {
    const newest = taken[taken.length - 1]!;
    return (
      <button type="button" className="oitems__thumb" aria-label={label}
        onClick={(event) => onOpen({ kind: 'photos', urls: taken.map((photo) => photo.url).reverse(), title: line.title, origin: event.currentTarget.getBoundingClientRect() })}>
        <img src={newest.thumbUrl ?? newest.url} alt="" loading="lazy" />
        {taken.length > 1 && <span className="oitems__more">{taken.length}</span>}
        <span className="oitems__taken" title="Photo taken of this order">📷</span>
      </button>
    );
  }
  if (!row.photoUrl) return <span className="oitems__thumb oitems__thumb--none" aria-hidden="true">📦</span>;
  if (line.box) {
    const { box } = line;
    return (
      <button type="button" className="oitems__thumb" aria-label={label}
        onClick={() => onOpen({ kind: 'crop', url: row.photoUrl!, box, title: line.title })}>
        <Crop url={row.photoUrl} box={box} width={48} height={48} fit="cover" alt="" />
      </button>
    );
  }
  return (
    <button type="button" className="oitems__thumb" aria-label={label}
      onClick={(event) => onOpen({ kind: 'photos', urls: [row.photoUrl!], title: line.title, origin: event.currentTarget.getBoundingClientRect() })}>
      <img src={row.photoUrl} alt="" loading="lazy" />
    </button>
  );
}

/** Orders by customer, in the order each first appears. */
function byBuyer(rows: readonly SaleRow[]): { key: string; name: string; rows: SaleRow[] }[] {
  const out = new Map<string, { key: string; name: string; rows: SaleRow[] }>();
  for (const row of rows) {
    const key = row.buyer.handle ?? `name:${row.buyer.name}`;
    const entry = out.get(key) ?? { key, name: row.buyer.name, rows: [] };
    entry.rows.push(row);
    out.set(key, entry);
  }
  return [...out.values()];
}

/**
 * Every piece in these orders, under its customer and then its order -
 * the order's reference always shown, even when a customer has just one -
 * each with its picture.
 * `named` heads each customer's pieces with their name and count.
 */
export function ItemsByBuyer({ rows, named = true }: { rows: readonly SaleRow[]; named?: boolean }) {
  const [open, setOpen] = useState<Open | null>(null);
  const buyers = byBuyer(rows);
  return (
    <>
      <div className="oitems">
        {buyers.map((buyer) => (
          <section key={buyer.key} className="oitems__buyer">
            {named && (
              <h3 className="oitems__name">
                <span>{buyer.name}</span>
                <small>{pcs(pieceCount(buyer.rows))}</small>
              </h3>
            )}
            {buyer.rows.map((row, index) => {
              const lines = linesOf(row);
              return (
                <div key={row.id} className="oitems__order" style={{ '--i': index } as CSSProperties}>
                  <h4 className="oitems__orderhead">
                    <OrderCode id={row.id} />
                    {/* A one-piece order's name is the piece's, shown just below. */}
                    <span className="oitems__ordername">{lines.length === 1 && lines[0]!.title === row.itemName ? '' : row.itemName}</span>
                    <small>{pcs(lineCount(lines))}</small>
                  </h4>
                  <ul className="oitems__list">
                    {lines.map((line, at) => (
                      <li key={`${row.id}-${at}`} className="oitems__line">
                        <LineThumb row={row} line={line} onOpen={setOpen} />
                        <span className="oitems__what">
                          <span className="oitems__title">{line.title}</span>
                        </span>
                        <span className="oitems__qty">×{line.quantity}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {open?.kind === 'photos' && (
        <Lightbox plain royal photos={open.urls} start={0} origin={open.origin} title={open.title} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'crop' && <CropLightbox url={open.url} box={open.box} title={open.title} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The sheet: every piece, under its customer. */
function ItemsSheet({ title, rows, onClose }: { title: string; rows: SaleRow[]; onClose: () => void }) {
  const buyers = byBuyer(rows);
  const named = buyers.length > 1 || buyers.some((buyer) => buyer.name !== title);
  return (
    <Modal title={`${title} · ${pcs(pieceCount(rows))}`} layout="panel" onClose={onClose}>
      <ItemsByBuyer rows={rows} named={named} />
    </Modal>
  );
}

/**
 * "5 items", which opens the list of them. `rows` are the orders counted:
 * leave cancelled ones out, as the order count does.
 */
export function PieceCount({ rows, title }: { rows: SaleRow[]; title: string }) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  const count = pieceCount(rows);
  return (
    <>
      <button type="button" className="oitems__count" aria-haspopup="dialog"
        onClick={(event) => { event.stopPropagation(); setOpen(true); }}>
        {pcs(count)}
      </button>
      {open && <ItemsSheet title={title} rows={rows} onClose={() => setOpen(false)} />}
    </>
  );
}
