import { HAS_KEYBOARD } from '../keyboard';
import { lotTag } from '@shared/routes';
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SkelCards } from '../components/PageSkeletons';
import { Link } from 'react-router-dom';
import {
  COMMON_CURRENCIES, SCENARIOS, amountForPaid, amountForRupees, formulaBase, formulaForLine, formulaMinor, formulaPaid,
  formulaWorking, paidCurrency, percentIds, seedAt, settleSteps, symbolOf,
  type CostFormula, type CostStage, type CostStep, type FormulaSource, type PercentOf,
} from '@shared/profit';
import type { ItemCostSheet } from '@shared/profit';
import { ApiRequestError, api, type BookLot, type BookRow, type CostsResponse, type SheetItem } from '../api';
import { CalcIcon } from '../components/CalcIcon';
import { ItemCostDialog } from '../components/ItemCostDialog';
import { orderCode } from '../components/OrderItems';
import { formatMoney } from '../format';
import { DueIcon } from '../components/ShipDialog';
import { ErrorNotice, Modal, PersonLink, Tile } from '../components/ui';

import { Select } from '../components/Select';
import { InfoTip } from '../components/InfoTip';
import { scrollToTopOf } from '../components/ScrollManager';
import '../styles/ProfitBook.css';

/**
 * Real profit as a book: lots, and what was sold from hand. A lot opens to
 * its orders, one sheet per customer, a row per order and columns per cost -
 * each cost as its calculator line works it out (priced in yuan, paid in
 * dollars, into rupees; weight × rate; a percentage of what it is of), every
 * cell typed straight into, per unit, for that one order. Selling price less
 * cost price is the profit.
 *
 * Each change is saved as it is made (a cell when you leave it) as that
 * order's own costs, never the calculator's, and can be undone one step at a
 * time - a column added or deleted, a payment split, a reset.
 */

const money = (minor: number) => formatMoney(minor, 'INR');
/** A sheet cell: rupees without the sign, the header already says ₹. */
const cell = (minor: number) => (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const short = (value: number, places = 2) => value.toLocaleString('en-IN', { maximumFractionDigits: places });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

type Tab = 'lots' | 'hand';

export interface BookTotals {
  salesMinor: number;
  costMinor: number;
  profitMinor: number;
  pendingMinor: number;
  /** Still owed on orders already sent out - dispatched or delivered on trust: counted in profit, not in hand. */
  sentUnpaidMinor: number;
  /** How many orders that is. */
  sentUnpaid: number;
  /** Owed on orders the seller closed unpaid: never coming, and taken off the profit. */
  writtenOffMinor: number;
  /** Orders with no cost steps at all, so no profit is counted on them. */
  uncosted: number;
}

const unitCost = (row: Pick<BookRow, 'steps'>) => row.steps.reduce((sum, step) => sum + step.amountMinor, 0);
const salesOf = (row: BookRow) => row.quantity * row.unitPriceMinor;
const costOf = (row: BookRow) => unitCost(row) * row.quantity;
const costed = (row: BookRow) => row.steps.length > 0;
const sellingOf = (row: BookRow) => row.unitPriceMinor / 100;

/** Sales, costs, profit (on costed orders only) and what is still owed, across some orders. */
export function bookTotals(rows: BookRow[]): BookTotals {
  const totals: BookTotals = {
    salesMinor: 0, costMinor: 0, profitMinor: 0, pendingMinor: 0, sentUnpaidMinor: 0, sentUnpaid: 0, writtenOffMinor: 0, uncosted: 0,
  };
  // An order of several pieces is several lines, and still one order sent out.
  const sentOrders = new Set<string>();
  for (const row of rows) {
    const writtenOff = row.writtenOffMinor ?? 0;
    totals.salesMinor += salesOf(row);
    totals.pendingMinor += row.pendingMinor;
    totals.writtenOffMinor += writtenOff;
    if (row.sentAt && row.pendingMinor > 0) {
      totals.sentUnpaidMinor += row.pendingMinor;
      sentOrders.add(row.orderId);
    }
    if (!costed(row)) {
      totals.uncosted += 1;
      continue;
    }
    totals.costMinor += costOf(row);
    /* Money the seller closed the order without: the goods went, the money never will. */
    totals.profitMinor += salesOf(row) - costOf(row) - writtenOff;
  }
  totals.sentUnpaid = sentOrders.size;
  return totals;
}

/** Profit as a share of what the costed orders sold for. */
function marginOf(rows: BookRow[], totals: BookTotals): number | null {
  const sold = rows.reduce((sum, row) => sum + (costed(row) ? salesOf(row) : 0), 0);
  return sold > 0 ? Math.round((totals.profitMinor / sold) * 100) : null;
}

export function ProfitBook({ shop, data, reload }: { shop?: string; data: CostsResponse | null; reload: () => void }) {
  const [tab, setTab] = useState<Tab>('lots');
  const [lotId, setLotId] = useState<string | null>(null);
  // Edits land here first, so a typed cell changes the sums at once.
  const [rows, setRows] = useState<BookRow[]>(data?.rows ?? []);
  const [sheets, setSheets] = useState<SheetItem[]>(data?.sheets ?? []);
  useEffect(() => {
    setRows(data?.rows ?? []);
    setSheets(data?.sheets ?? []);
  }, [data]);
  // Opening a lot, or going back to the list, starts at the book's top -
  // not the page's, which is the header above the shop's tabs.
  const top = useRef<HTMLDivElement>(null);
  const shownLot = useRef(lotId);
  useEffect(() => {
    if (shownLot.current === lotId) return;
    shownLot.current = lotId;
    if (top.current && top.current.getBoundingClientRect().top < 0) scrollToTopOf(top.current);
  }, [lotId]);

  const { inHand, inLots } = useMemo(() => ({
    inHand: rows.filter((row) => !row.lotId),
    inLots: rows.filter((row) => row.lotId),
  }), [rows]);

  if (!data) return <SkelCards n={2} h={140} mark={false} />;

  const lot = lotId ? data.lots.find((entry) => entry.id === lotId) ?? null : null;
  const scope = lot ? inLots.filter((row) => row.lotId === lot.id) : tab === 'lots' ? inLots : inHand;
  const change = (next: BookRow) => setRows((now) => now.map((row) => (row.rowId === next.rowId ? next : row)));
  /** An item's own costs saved: every order of it without costs of its own counts them now, in every lot. */
  const itemCosts = (listingId: string, sheet: ItemCostSheet | null) => {
    setRows((now) => now.map((row) => (row.listingId === listingId && !row.own && !row.pieceId
      ? { ...row, steps: sheet?.steps ?? [], templateId: sheet?.templateId ?? null, templateName: sheet?.templateName ?? null }
      : row)));
    setSheets((now) => now.map((item) => (item.listingId === listingId
      ? { ...item, sheet, costMinor: (sheet?.steps ?? []).reduce((sum, step) => sum + step.amountMinor, 0) }
      : item)));
  };

  return (
    <div className="stack" ref={top}>
      {lot ? (
        <div className="pbook__lothead">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setLotId(null)}>‹ All lots</button>
          <div>
            <Link to={`/lot/${lot.id}`} className="inscard__title">{lotTag(lot.name)}</Link>
            <small>{[lot.number, statusName(lot.status)].filter(Boolean).join(' · ')}</small>
          </div>
        </div>
      ) : (
        <div className="inssegs" role="tablist" aria-label="Lots or in hand">
          {([['lots', 'Lots', data.lots.length], ['hand', 'In hand', inHand.length]] as const).map(([id, label, count]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id}
              className={`inscat${tab === id ? ' is-on' : ''}`} onClick={() => setTab(id)}>
              {label}<span className="inscat__n">{count}</span>
            </button>
          ))}
        </div>
      )}

      <Totals rows={scope} />

      {lot || tab === 'hand' ? (
        <CustomerSheets key={lot?.id ?? 'hand'} title={lot?.name ?? 'In hand'} rows={scope} customers={data.customers} shop={shop}
          sheets={sheets} onItemCosts={itemCosts} onChange={change} onFailed={reload} empty={lot ? 'No orders in this lot yet.' : 'Nothing sold from hand yet.'} />
      ) : (
        <LotList lots={data.lots} rows={inLots} onOpen={setLotId} />
      )}
    </div>
  );
}

function statusName(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function Totals({ rows }: { rows: BookRow[] }) {
  const totals = useMemo(() => bookTotals(rows), [rows]);
  const margin = marginOf(rows, totals);
  return (
    <>
      <div className="tiles tiles--four">
        <Tile value={money(totals.costMinor)} label="Cost price" tone="blue" />
        <Tile value={money(totals.profitMinor)} label={margin !== null ? `Profit · ${margin}%` : 'Profit'} tone="green" />
        <Tile value={money(totals.salesMinor)} label="Selling price" />
        <Tile value={money(totals.pendingMinor)} label="Pending" />
      </div>
      {totals.sentUnpaidMinor > 0 && (
        <p className="notice notice--warn owed-alert" role="alert" style={{ margin: 0 }}>
          <DueIcon />
          <span>
            <b>{money(totals.sentUnpaidMinor)} sent out unpaid</b> on {plural(totals.sentUnpaid, 'order')}: dispatched on trust and
            counted in the profit, but not in your hands yet. If it never comes, the profit is {money(totals.profitMinor - totals.sentUnpaidMinor)}.
          </span>
        </p>
      )}
      {totals.writtenOffMinor > 0 && (
        <p className="faint" style={{ margin: 0 }}>
          {money(totals.writtenOffMinor)} written off on orders you closed unpaid - taken off the profit.
        </p>
      )}
      {totals.uncosted > 0 && (
        <p className="faint">
          {plural(totals.uncosted, 'item')} {totals.uncosted === 1 ? 'has' : 'have'} no cost yet, so no profit is counted on
          {totals.uncosted === 1 ? ' it' : ' them'}. Tap ＋ Add cost on the item below, or type the cost price into the sheet.
        </p>
      )}
    </>
  );
}

function LotList({ lots, rows, onOpen }: { lots: BookLot[]; rows: BookRow[]; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('');
  // Every lot's sums in one pass over the orders.
  const byLot = useMemo(() => {
    const mine = new Map<string, BookRow[]>();
    for (const row of rows) if (row.lotId) mine.set(row.lotId, [...(mine.get(row.lotId) ?? []), row]);
    return new Map([...mine].map(([id, list]) => {
      const totals = bookTotals(list);
      return [id, { list, totals, margin: marginOf(list, totals), customers: new Set(list.map((row) => row.buyerId)).size }];
    }));
  }, [rows]);

  if (lots.length === 0) return <p className="muted">No lots yet.</p>;
  const needle = query.trim().toLowerCase();
  const shown = needle ? lots.filter((lot) => `${lot.name} ${lot.number ?? ''}`.toLowerCase().includes(needle)) : lots;

  return (
    <div className="stack">
      {lots.length > 5 && (
        <input className="pbook__find" type="search" value={query} placeholder="Find a lot" aria-label="Find a lot"
          onChange={(event) => setQuery(event.target.value)} />
      )}
      {shown.length === 0 && <p className="muted">No lot called that.</p>}
      {shown.map((lot) => {
        const entry = byLot.get(lot.id);
        const totals = entry?.totals ?? bookTotals([]);
        const count = entry?.list.length ?? 0;
        const costedShare = count > 0 ? (count - totals.uncosted) / count : 0;
        return (
          <button key={lot.id} type="button" className={`inscard pbook__lot${totals.profitMinor < 0 ? ' inscard--loss' : ''}`}
            onClick={() => onOpen(lot.id)}>
            <span className="inscard__head inscard__head--plain pbook__lotrow">
              <span>
                <span className="inscard__title">{lotTag(lot.name)}</span>
                <small>
                  {[lot.number, statusName(lot.status), plural(count, 'order'), plural(entry?.customers ?? 0, 'customer')]
                    .filter(Boolean).join(' · ')}
                </small>
              </span>
              <span className={`inscard__big${totals.profitMinor < 0 ? ' is-loss' : ''}`}>
                {money(totals.profitMinor)}<small>{entry && entry.margin !== null ? `profit · ${entry.margin}%` : 'profit'}</small>
              </span>
            </span>
            <span className="inscard__facts">
              <span>Cost price {money(totals.costMinor)}</span>
              <span>Selling price {money(totals.salesMinor)}</span>
              {totals.pendingMinor > 0 && <span className="badge badge--warn">{money(totals.pendingMinor)} pending</span>}
              {totals.uncosted > 0 && <span className="badge">{totals.uncosted} not costed</span>}
            </span>
            {count > 0 && (
              <span className="pbook__meter" title={`${Math.round(costedShare * 100)}% of orders costed`}>
                <span style={{ width: `${costedShare * 100}%` }} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A cost column: one label, the same across every order in view. */
interface Column { key: string; label: string; stage: CostStage; id: string }

const keyOf = (label: string) => label.trim().toLowerCase();
const slug = (label: string) => keyOf(label).replace(/[^\w-]+/g, '_').slice(0, 40) || 'cost';
const stepIn = (row: BookRow, column: Column) => row.steps.find((step) => keyOf(step.label) === column.key);
const round4 = (value: number) => Math.round(value * 1e4) / 1e4;
const sym = (currency: string) => symbolOf(currency).trim();

/** Always there, so a sheet with no costs yet still has a cell to type the first into. */
const ITEM_PRICE: Column = { key: 'item price', label: 'Item price', stage: 'buying', id: 'item' };

function columnsFor(rows: BookRow[], extra: Column[]): Column[] {
  const found = new Map<string, Column>([[ITEM_PRICE.key, ITEM_PRICE]]);
  for (const row of rows) {
    for (const step of row.steps) {
      const key = keyOf(step.label);
      if (!found.has(key)) found.set(key, { key, label: step.label, stage: step.stage, id: step.id });
    }
  }
  for (const column of extra) if (!found.has(column.key)) found.set(column.key, column);
  return [...found.values()];
}

/**
 * What the sheet shows of a cost, as its calculator line has it - every
 * setting and every currency its own column, all in the cost's colour: the
 * percentage it is, the kg (or units a shipment is shared over), the price
 * in each currency it is priced in, what is paid in each currency it is paid
 * in, and always the rupees. Orders costed with different calculators sit
 * side by side, each filling the columns its own calculator has.
 */
type PartKind = 'percent' | 'count' | 'amount' | 'paid' | 'inr';
interface Part {
  column: Column;
  kind: PartKind;
  /** What hiding it remembers. */
  key: string;
  /** The currency its money is in; '' for a percentage or a count. */
  currency: string;
  tone: number;
  /** The unit its number is in, for the header: "%", "kg", "$/kg", "¥". */
  unit: string;
  /** A count part: what it counts. */
  counts?: 'kg' | 'shared';
}

const TONES = 6;
const unique = <T,>(list: T[]) => [...new Set(list)];

/** A currency's sign - with its code where another currency here shares the sign, as yuan and yen do. */
function currencyLabel(currency: string, all: string[]): string {
  const sign = sym(currency);
  return all.some((other) => other !== currency && sym(other) === sign) ? `${sign} ${currency}` : sign;
}

/** Every currency the costs in some orders are priced or paid in. */
function currenciesIn(rows: BookRow[]): string[] {
  return unique(rows.flatMap((row) => row.steps.flatMap((step) => (step.formula ? [step.formula.currency, paidCurrency(step.formula)] : []))));
}

/** Whether a formula is shown in an amount part of this currency - a price, not a percentage. */
const pricedIn = (formula: CostFormula | null | undefined, currency: string) =>
  Boolean(formula && formula.currency === currency && (currency !== 'INR' || formula.via || formula.perKg || formula.shared));
/** Whether a formula is shown in a paid part of this currency: through another, or a total by weight or shipment. */
const paidIn = (formula: CostFormula | null | undefined, currency: string) =>
  Boolean(formula && paidCurrency(formula) === currency && currency !== 'INR'
    && (formula.via || formula.perKg || formula.shared));

function partsFor(columns: Column[], rows: BookRow[], tones: Map<string, number>, all: string[]): Part[] {
  const parts: Part[] = [];
  for (const column of columns) {
    const tone = tones.get(column.key) ?? 0;
    const formulas = rows.map((row) => stepIn(row, column)?.formula).filter((entry): entry is CostFormula => Boolean(entry));
    if (formulas.some((entry) => entry.percentOf)) {
      parts.push({ column, kind: 'percent', key: `${column.key}·percent`, currency: '', tone, unit: '%' });
    }
    if (formulas.some((entry) => entry.perKg)) {
      parts.push({ column, kind: 'count', key: `${column.key}·kg`, currency: '', tone, unit: 'kg', counts: 'kg' });
    }
    if (formulas.some((entry) => entry.shared)) {
      parts.push({ column, kind: 'count', key: `${column.key}·shared`, currency: '', tone, unit: 'items', counts: 'shared' });
    }
    for (const currency of unique(formulas.filter((entry) => pricedIn(entry, entry.currency)).map((entry) => entry.currency))) {
      const mine = formulas.filter((entry) => pricedIn(entry, currency));
      const per = mine.some((entry) => entry.perKg) ? '/kg' : mine.some((entry) => entry.shared) ? '/order' : '';
      parts.push({ column, kind: 'amount', key: `${column.key}·abroad·${currency}`, currency, tone, unit: `${currencyLabel(currency, all)}${per}` });
    }
    for (const currency of unique(formulas.filter((entry) => paidIn(entry, paidCurrency(entry))).map((entry) => paidCurrency(entry)))) {
      parts.push({ column, kind: 'paid', key: `${column.key}·paid·${currency}`, currency, tone, unit: currencyLabel(currency, all) });
    }
    parts.push({ column, kind: 'inr', key: column.key, currency: 'INR', tone, unit: '₹' });
  }
  return parts;
}

const partName = (part: Part) => `${part.column.label} ${part.unit}`;

/** The item price in rupees: what a cost price typed straight in moves. */
const ITEM_PART: Part = { column: ITEM_PRICE, kind: 'inr', key: ITEM_PRICE.key, currency: 'INR', tone: 0, unit: '₹' };

/**
 * Whether a column is one this order's calculator has: rupees always; a
 * setting or a currency when its cost has it - or, a cost not worked out yet,
 * a price it can take.
 */
function fits(row: BookRow, part: Part): boolean {
  if (part.kind === 'inr') return true;
  const step = stepIn(row, part.column);
  if (partValue(step, part) !== null) return true;
  return !step?.formula && (part.kind === 'amount' || part.kind === 'paid');
}

/** A cost's value as one part shows it; null where the part is not this order's - another calculator's currency. */
function partValue(step: CostStep | undefined, part: Pick<Part, 'kind' | 'currency' | 'counts'>): number | null {
  if (!step) return null;
  const formula = step.formula;
  switch (part.kind) {
    case 'inr': return step.amountMinor / 100;
    case 'percent': return formula?.percentOf?.percent ?? null;
    case 'count': return (part.counts === 'kg' ? formula?.perKg : formula?.shared) ?? null;
    case 'amount': return pricedIn(formula, part.currency) ? formula!.amount : null;
    case 'paid': return paidIn(formula, part.currency) ? formulaPaid(formula!) : null;
  }
}

/** The calculator a cost's sums come from: the shop's default, else the calculator's first way in. */
type Source = FormulaSource & { name: string; id?: string };
const STARTER: Source = SCENARIOS[0]!.sheet();

/** The calculator line a column is, by its label or its id: null for the item price, undefined for none. */
function lineIdFor(column: Column | undefined, source: Source): string | null | undefined {
  if (!column) return undefined;
  if (column.key === ITEM_PRICE.key) return null;
  return source.lines.find((line) => keyOf(line.label) === column.key || line.id === column.id)?.id;
}

/**
 * A cost's formula, or the one it would have: its calculator line's, worked
 * back from the rupees it already is - else the same cost's on another order
 * here. A copy either way. Null for a cost the calculator keeps in rupees.
 */
function formulaOf(row: BookRow, column: Column, rows: BookRow[], source: Source): CostFormula | null {
  const step = stepIn(row, column);
  if (step?.formula) return step.formula;
  const rupees = (step?.amountMinor ?? 0) / 100;
  const lineId = lineIdFor(column, source);
  if (lineId !== undefined) {
    const formula = formulaForLine(source, lineId, rupees);
    return formula ? fitPercent(row, column, formula, rupees) : null;
  }
  for (const other of rows) {
    const formula = stepIn(other, column)?.formula;
    if (formula && !formula.percentOf) return seedAt(formula, rupees, formula.perKg || formula.shared ? formula.amount : undefined);
  }
  return null;
}

/**
 * A percentage cost given the share that makes it what it already costs, so
 * taking on the calculator's sums never moves the rupees. The calculator's
 * own share when there is nothing to keep, or nothing to take it of.
 */
function fitPercent(row: BookRow, column: Column, formula: CostFormula, rupees: number): CostFormula {
  const of = formula.percentOf;
  if (!of || rupees <= 0) return formula;
  const whole = { ...formula, percentOf: { ...of, percent: 100 } };
  const base = stepIn({ ...row, steps: withFormula(row, column, whole) }, column)?.amountMinor ?? 0;
  return base > 0 ? { ...formula, percentOf: { ...of, percent: round4((rupees * 100 * 100) / base) } } : formula;
}

const columnOf = (step: CostStep): Column => ({ key: keyOf(step.label), label: step.label, stage: step.stage, id: step.id });

/**
 * An order as the sheet shows it: a cost saved with only its rupees takes on
 * its calculator line's sums, worked back from those rupees - so the item
 * price shows in its own currency too. Nothing moves and nothing is saved
 * until a cell is typed into.
 */
function derive(row: BookRow, source: Source): BookRow {
  if (row.steps.every((step) => step.formula)) return row;
  let steps = row.steps;
  for (const step of row.steps) {
    if (step.formula) continue;
    const column = columnOf(step);
    const lineId = lineIdFor(column, source);
    const rupees = step.amountMinor / 100;
    const found = lineId === undefined ? null : formulaForLine(source, lineId, rupees);
    if (!found) continue;
    const fitted = found.percentOf ? fitPercent({ ...row, steps }, column, found, rupees) : found;
    // A percentage is shown in what it is paid in: its rupees, through its sums.
    const formula = fitted.percentOf && (fitted.currency !== 'INR' || fitted.via)
      ? { ...fitted, amount: round4(amountForRupees(fitted, rupees) ?? rupees) }
      : fitted.percentOf ? { ...fitted, amount: rupees } : fitted;
    steps = steps.map((entry) => (entry === step ? { ...entry, formula } : entry));
  }
  return steps === row.steps ? row : { ...row, steps };
}

/** How wide the item column is dragged, kept in this browser only. */
const ITEM_WIDTH_KEY = 'figmark.pbook.itemWidth';
const ITEM_WIDTH = { start: 148, min: 96, max: 360 };
const fitItemWidth = (width: number) => Math.round(Math.min(ITEM_WIDTH.max, Math.max(ITEM_WIDTH.min, width)));
function readItemWidth(): number {
  try {
    const saved = Number(window.localStorage.getItem(ITEM_WIDTH_KEY));
    return saved ? fitItemWidth(saved) : ITEM_WIDTH.start;
  } catch {
    return ITEM_WIDTH.start;
  }
}

/**
 * The line on the item column's right edge: drag it (mouse or finger) to widen
 * or narrow the column on every sheet; arrow keys nudge it, a double tap resets it.
 */
function ItemWidthHandle({ width, onWidth, row = false }: { width: number; onWidth: (width: number) => void; row?: boolean }) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  return (
    // The header's handle is the one keyboards and screen readers get; each row's is a grip for the pointer only.
    <span className={`pbook__resize${row ? ' pbook__resize--row' : ''}`} {...(row ? { 'aria-hidden': true } : {
      role: 'separator', 'aria-orientation': 'vertical' as const, 'aria-label': 'Item column width',
      'aria-valuenow': width, 'aria-valuemin': ITEM_WIDTH.min, 'aria-valuemax': ITEM_WIDTH.max, tabIndex: 0,
    })}
      title="Drag to resize · double-tap to reset"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => {
        if (drag.current) onWidth(fitItemWidth(drag.current.width + event.clientX - drag.current.x));
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onDoubleClick={() => onWidth(ITEM_WIDTH.start)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 40 : 10;
        if (event.key === 'ArrowLeft') onWidth(fitItemWidth(width - step));
        else if (event.key === 'ArrowRight') onWidth(fitItemWidth(width + step));
        else return;
        event.preventDefault();
      }} />
  );
}

/** Which columns are folded away, kept in this browser only. */
const HIDDEN_KEY = 'figmark.pbook.hidden';
function readHidden(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

/** The profit book's own selling price and quantity for an order; a figure null puts the order's back. */
type BookChange = { unitPriceMinor?: number | null; quantity?: number | null };

/**
 * One order changing: as it was, as it shows until saved, and what to save -
 * its costs (null: back to the item's; left out: as they are) and the book's
 * own selling price and quantity.
 */
interface Change { before: BookRow; after: BookRow; steps?: CostStep[] | null; book?: BookChange }

/** How to put a change back: the orders as they were, and the columns. */
interface Undo { label: string; rows: BookRow[]; extra: Column[]; hidden: string[] }

/** A row's steps with one cost set, and every percentage that leans on it worked out again. */
function withCost(row: BookRow, column: Column, amountMinor: number, formula: CostFormula | null): CostStep[] {
  const at = row.steps.findIndex((step) => keyOf(step.label) === column.key);
  const base = at >= 0 ? row.steps[at]! : { id: column.id, label: column.label, stage: column.stage, amountMinor: 0 };
  const { formula: _old, ...rest } = base;
  const next: CostStep = formula ? { ...rest, amountMinor, formula } : { ...rest, amountMinor };
  return settleSteps(at >= 0 ? row.steps.map((step, index) => (index === at ? next : step)) : [...row.steps, next], sellingOf(row));
}

const withFormula = (row: BookRow, column: Column, formula: CostFormula) => withCost(row, column, formulaMinor(formula), formula);

/** A formula without its percentage: typed over, a percentage cost becomes a fixed one. */
function fixed(formula: CostFormula): CostFormula {
  const { percentOf: _of, ...rest } = formula;
  return rest;
}

/**
 * One part of a cost typed in, or cleared: the other parts follow through its
 * sums, and so does every percentage of it. Null when nothing changes, or
 * when the part is not one this order's calculator has.
 */
function setPart(row: BookRow, part: Part, value: number | null, guess: CostFormula | null): CostStep[] | null {
  const { column, kind } = part;
  const step = stepIn(row, column);
  if (value === null) {
    if (!step || kind === 'count' || kind === 'percent') return null;
    if (kind === 'inr') return settleSteps(row.steps.filter((entry) => entry !== step), sellingOf(row));
    // A price abroad cleared: the rupees stay, as a fixed amount.
    return step.formula ? withCost(row, column, step.amountMinor, null) : null;
  }
  const current = step?.formula ?? guess;
  if (kind === 'percent') {
    const of = current?.percentOf;
    return of && current ? withFormula(row, column, { ...current, percentOf: { ...of, percent: round4(value) } }) : null;
  }
  const formula = current ? fixed(current) : null;
  if (kind === 'inr') {
    const amount = formula ? amountForRupees(formula, value) : null;
    return formula && amount !== null
      ? withFormula(row, column, { ...formula, amount: round4(amount) })
      : withCost(row, column, Math.round(value * 100), null);
  }
  if (!formula) return null;
  if (kind === 'count') {
    if (!(value > 0)) return null;
    if (part.counts === 'kg' ? !formula.perKg : !formula.shared) return null;
    return withFormula(row, column, part.counts === 'kg' ? { ...formula, perKg: round4(value) } : { ...formula, shared: round4(value) });
  }
  // A price is typed in the currency its calculator has it in, or not at all.
  if (kind === 'amount' ? formula.currency !== part.currency : paidCurrency(formula) !== part.currency) return null;
  const amount = kind === 'amount' ? value : amountForPaid(formula, value);
  return amount === null ? null : withFormula(row, column, { ...formula, amount: round4(amount) });
}

/** A supplier payment being shared out: over which orders, into what, how much. */
interface Split { partKey: string; amount: string; picked: string[]; base: BookRow[] }

function CustomerSheets({ title, rows: given, customers, shop, sheets, onItemCosts, onChange, onFailed, empty }: {
  title: string;
  rows: BookRow[];
  customers: CostsResponse['customers'];
  shop?: string;
  /** Each item's own costs, for adding them to one sold without. */
  sheets: SheetItem[];
  onItemCosts: (listingId: string, sheet: ItemCostSheet | null) => void;
  onChange: (row: BookRow) => void;
  onFailed: () => void;
  empty: string;
}) {
  const [extra, setExtra] = useState<Column[]>([]);
  const [hidden, setHidden] = useState<string[]>(readHidden);
  const [itemWidth, setItemWidth] = useState(readItemWidth);
  const [history, setHistory] = useState<Undo[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  // Deleting a column with costs in it asks once, on the button itself.
  const [dropping, setDropping] = useState<string | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  const [editing, setEditing] = useState<{ rowId: string; column: Column } | null>(null);
  const [split, setSplit] = useState<Split | null>(null);
  const [templates, setTemplates] = useState<{ list: Source[]; main: Source }>({ list: [], main: STARTER });
  const [failed, setFailed] = useState<string | null>(null);
  // The item whose own costs are being added, from the sheet.
  const [costing, setCosting] = useState<BookRow | null>(null);
  // Each order's sums from the calculator its item was costed with; the shop's default for the rest.
  const sourceFor = (row: BookRow): Source => templates.list.find((entry) => entry.id === row.templateId) ?? templates.main;
  const rows = useMemo(() => given.map((row) => derive(row, sourceFor(row))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [given, templates]);
  const columns = useMemo(() => columnsFor(split?.base ?? rows, extra), [rows, split, extra]);
  // A cost keeps its colour from sheet to sheet, whichever columns a customer's orders have.
  const tones = useMemo(() => new Map(columns.map((column, at) => [column.key, at % TONES])), [columns]);
  const currencies = useMemo(() => currenciesIn(rows), [rows]);
  const parts = useMemo(() => partsFor(columns, rows, tones, currencies), [columns, rows, tones, currencies]);
  const shown = parts.filter((part) => !hidden.includes(part.key));
  // An order of more than one item anywhere here: profit shows per item as well as in total.
  const multi = rows.some((row) => row.quantity > 1);
  /** The columns one customer's orders have, in their calculators' order - and no one else's. */
  const partsOf = (list: BookRow[]) => partsFor(columnsFor(list, extra), list, tones, currencies).filter((part) => !hidden.includes(part.key));
  // Which calculator each order's sums come from, named where a sheet mixes them.
  const sourceNames = useMemo(() => new Map(rows.map((row) => [row.rowId, row.templateId
    ? templates.list.find((entry) => entry.id === row.templateId)?.name ?? row.templateName ?? 'Another calculator'
    : templates.main.name])), [rows, templates]);
  const mixed = new Set(sourceNames.values()).size > 1;

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    } catch {
      // Private window: the columns fold for this visit only.
    }
  }, [hidden]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ITEM_WIDTH_KEY, String(itemWidth));
    } catch {
      // Private window: the width holds for this visit only.
    }
  }, [itemWidth]);

  // The calculator's own sums, for a cost that has none yet.
  useEffect(() => {
    void api.profitTemplates(shop)
      .then((result) => {
        const main = result.templates.find((entry) => entry.isDefault) ?? result.templates[0] ?? STARTER;
        setTemplates({ list: result.templates, main });
      })
      .catch(() => undefined);
  }, [shop]);

  const groups = useMemo(() => {
    const byBuyer = new Map<string, BookRow[]>();
    for (const row of rows) byBuyer.set(row.buyerId, [...(byBuyer.get(row.buyerId) ?? []), row]);
    // An order's lines sit together, under its order ID, in the order they were placed.
    const byOrder = (mine: BookRow[]) => {
      const orders = new Map<string, BookRow[]>();
      for (const row of mine) orders.set(row.orderId, [...(orders.get(row.orderId) ?? []), row]);
      return [...orders.values()].flat();
    };
    return [...byBuyer].map(([buyerId, mine]) => ({ buyerId, rows: byOrder(mine), totals: bookTotals(mine) }))
      .sort((a, b) => b.totals.pendingMinor - a.totals.pendingMinor
        || (customers[a.buyerId]?.name ?? '').localeCompare(customers[b.buyerId]?.name ?? ''));
  }, [rows, customers]);

  // Ctrl/⌘+Z outside a cell undoes the last change; inside one, the browser's own undo.
  const undoRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select')) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undoRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The fields a split can go into, from the orders as they were when it opened -
  // not as it is showing them, or every keystroke would feed on its own result.
  const splitBase = split?.base;
  const splitParts = useMemo(
    () => (splitBase
      // Money a supplier is paid: not a percentage, a weight, or a rate per kg.
      ? partsFor(columnsFor(splitBase, extra), splitBase, tones, currenciesIn(splitBase))
        .filter((part) => part.kind !== 'count' && part.kind !== 'percent' && !part.unit.includes('/'))
      : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [splitBase, extra],
  );

  /** A split as it stands: what each ticked order's costs become. */
  const splitChanges = useMemo((): Change[] => {
    if (!split) return [];
    const part = splitParts.find((entry) => entry.key === split.partKey);
    const paid = Number(split.amount.replace(/[,\s]/g, ''));
    if (!part || !(paid > 0) || !Number.isFinite(paid)) return [];
    // Only orders whose calculator has this field, in this currency: a $ payment is not shared over a yen order.
    const chosen = split.base.filter((row) => split.picked.includes(row.rowId) && fits(row, part));
    // Shared by what each was worth in that field; equally per unit when none has a value yet.
    const worth = (row: BookRow) => (partValue(stepIn(row, part.column), part) ?? 0) * row.quantity;
    const total = chosen.reduce((sum, row) => sum + worth(row), 0);
    const weight = total > 0 ? worth : (row: BookRow) => row.quantity;
    const sum = total > 0 ? total : chosen.reduce((all, row) => all + row.quantity, 0);
    const changes: Change[] = [];
    for (const row of chosen) {
      // Shared by value, an order with none in that field takes none of it.
      if (weight(row) === 0) continue;
      const steps = setPart(row, part, (paid * weight(row)) / sum / row.quantity, formulaOf(row, part.column, split.base, sourceFor(row)));
      if (steps) changes.push({ before: row, after: { ...row, steps, own: true }, steps });
    }
    return changes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [split, splitParts, templates]);

  // As the amount is typed, the sheet and every sum on it follow - saved on Done.
  useEffect(() => {
    if (!split) return;
    const after = new Map(splitChanges.map((change) => [change.after.rowId, change.after]));
    for (const row of split.base) onChange(after.get(row.rowId) ?? row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splitChanges]);

  if (rows.length === 0) return <p className="muted">{empty}</p>;

  /** Saves some orders' costs in one call. The sums move now; the answer replaces the guess. */
  async function push(changes: Change[]) {
    if (changes.length === 0) return;
    for (const change of changes) onChange(change.after);
    try {
      const saved = await api.saveOrderCostsBatch(changes.map((change) => ({
        orderId: change.before.orderId,
        ...(change.before.pieceId ? { pieceId: change.before.pieceId } : {}),
        ...(change.steps !== undefined ? { steps: change.steps } : {}),
        ...(change.book !== undefined ? { book: change.book } : {}),
      })), shop);
      const byId = new Map(saved.rows.map((row) => [row.rowId, row]));
      for (const { after } of changes) {
        const answer = byId.get(after.rowId);
        if (answer) {
          onChange({ ...after, steps: answer.steps, own: answer.own, quantity: answer.quantity, unitPriceMinor: answer.unitPriceMinor });
        }
      }
    } catch (err) {
      for (const { before } of changes) onChange(before);
      setFailed(err instanceof ApiRequestError ? err.message : 'Could not save that change.');
      if (!(err instanceof ApiRequestError)) onFailed();
    }
  }

  /** A change worth undoing: remembered first, then made. */
  function commit(label: string, changes: Change[], view: { extra?: Column[]; hidden?: string[] } = {}) {
    setFailed(null);
    setHistory((now) => [...now.slice(-49), { label, rows: changes.map((change) => change.before), extra, hidden }]);
    if (view.extra) setExtra(view.extra);
    if (view.hidden) setHidden(view.hidden);
    return push(changes);
  }

  const withSteps = (row: BookRow, steps: CostStep[]): Change => ({ before: row, after: { ...row, steps, own: true }, steps });

  function undo() {
    const last = history[history.length - 1];
    if (!last || split) return;
    setFailed(null);
    setHistory((now) => now.slice(0, -1));
    setExtra(last.extra);
    setHidden(last.hidden);
    setDropping(null);
    void push(last.rows.map((was) => ({
      before: rows.find((row) => row.rowId === was.rowId) ?? was,
      after: was,
      // An order that had the item's costs goes back to them, not to a copy.
      steps: was.own ? was.steps : null,
      book: { unitPriceMinor: was.unitPriceMinor, quantity: was.quantity },
    })));
  }
  undoRef.current = undo;

  function save(label: string, row: BookRow, steps: CostStep[] | null) {
    if (!steps || JSON.stringify(steps) === JSON.stringify(row.steps)) return;
    void commit(label, [withSteps(row, steps)]);
  }

  function typePart(row: BookRow, part: Part, value: number | null) {
    save(`${partName(part)} for ${row.itemName}`, row, setPart(row, part, value, formulaOf(row, part.column, rows, sourceFor(row))));
  }

  /**
   * The selling price a unit, for the book only: the buyer's order and what
   * they owe stay as they are. Costs that are a percentage of it follow.
   * Cleared, it is the order's again.
   */
  function typeSelling(row: BookRow, value: number | null) {
    const unitPriceMinor = value === null ? row.orderUnitPriceMinor : Math.round(value * 100);
    if (unitPriceMinor === row.unitPriceMinor) return;
    const steps = row.steps.length ? settleSteps(row.steps, unitPriceMinor / 100) : row.steps;
    const moved = JSON.stringify(steps) !== JSON.stringify(row.steps);
    void commit(`selling price for ${row.itemName}`, [{
      before: row,
      after: { ...row, unitPriceMinor, steps, own: row.own || moved },
      ...(moved ? { steps } : {}),
      book: { unitPriceMinor },
    }]);
  }

  /** How many, for the book only. Cleared, it is the order's again. */
  function typeQuantity(row: BookRow, value: number | null): boolean {
    const quantity = value === null ? row.orderQuantity : Math.round(value);
    if (quantity === row.quantity) return true;
    if (!(quantity >= 1)) {
      setFailed('A quantity is at least 1.');
      return false;
    }
    void commit(`quantity for ${row.itemName}`, [{ before: row, after: { ...row, quantity }, book: { quantity } }]);
    return true;
  }

  /**
   * The cost price a unit typed straight in: the item price moves to make it
   * so - through its own sums, and with every percentage that leans on it -
   * and the other costs stay. Cleared, the order has no costs.
   */
  function typeCost(row: BookRow, value: number | null): boolean {
    if (value === null) {
      if (row.steps.length) save(`cost price for ${row.itemName}`, row, []);
      return true;
    }
    const target = Math.round(value * 100);
    if (target === unitCost(row) && costed(row)) return true;
    const guess = formulaOf(row, ITEM_PRICE, rows, sourceFor(row));
    const at = (rupees: number) => setPart(row, ITEM_PART, rupees, guess);
    const now = (stepIn(row, ITEM_PRICE)?.amountMinor ?? 0) / 100;
    const here = at(now) ?? row.steps;
    const there = at(now + 100);
    const t0 = unitCost({ steps: here });
    // How much the cost price moves for each rupee of item price: more than one where a percentage leans on it.
    const slope = there ? (unitCost({ steps: there }) - t0) / 100 : 100;
    const item = now + (target - t0) / (slope > 0 ? slope : 100);
    if (item < 0) {
      setFailed(`The other costs already come to ${money(t0 - Math.round(now * 100))} an item. Lower them in their columns first.`);
      return false;
    }
    save(`cost price for ${row.itemName}`, row, at(round4(item)));
    return true;
  }

  /** The profit on one item typed in: the order's total profit is that times its items. */
  const typeItemProfit = (row: BookRow, value: number | null): boolean =>
    value === null ? false : typeProfit(row, value * row.quantity);

  /** The profit on the order typed in: the cost price a unit becomes what leaves it. */
  function typeProfit(row: BookRow, value: number | null): boolean {
    if (value === null) return false;
    const cost = (salesOf(row) / 100 - value) / row.quantity;
    if (cost < 0) {
      setFailed(`A profit of more than ${money(salesOf(row))} would need a cost below nothing. Change the selling price instead.`);
      return false;
    }
    return typeCost(row, cost);
  }

  function addColumn() {
    const label = (adding ?? '').trim();
    setAdding(null);
    if (!label || columns.some((column) => column.key === keyOf(label))) return;
    void commit(`add ${label}`, [], { extra: [...extra, { key: keyOf(label), label, stage: 'selling', id: slug(label) }] });
  }

  function dropColumn(column: Column) {
    const holding = rows.filter((row) => stepIn(row, column));
    if (holding.length > 0 && dropping !== column.key) {
      setDropping(column.key);
      return;
    }
    setDropping(null);
    void commit(`delete ${column.label}`,
      holding.map((row) => withSteps(row, settleSteps(row.steps.filter((step) => keyOf(step.label) !== column.key), sellingOf(row)))),
      { extra: extra.filter((entry) => entry.key !== column.key) });
  }

  function toggleColumn(key: string) {
    const next = hidden.includes(key) ? hidden.filter((entry) => entry !== key) : [...hidden, key];
    void commit(hidden.includes(key) ? 'show a column' : 'hide a column', [], { hidden: next });
  }

  function openSplit() {
    setDropping(null);
    const first = parts.find((part) => part.kind === 'paid') ?? parts.find((part) => part.kind === 'amount')
      ?? parts.find((part) => part.column.key === ITEM_PRICE.key)!;
    setSplit({ partKey: first.key, amount: '', picked: rows.map((row) => row.rowId), base: rows });
  }

  function closeSplit(keep: boolean) {
    if (!split) return;
    const part = splitParts.find((entry) => entry.key === split.partKey);
    if (keep && splitChanges.length > 0 && part) {
      void commit(`split ${sym(part.currency)}${split.amount} into ${partName(part)}`, splitChanges);
    } else {
      for (const row of split.base) onChange(row);
    }
    setSplit(null);
  }

  /** The sheet as a spreadsheet file: every order, the columns in view. */
  function download() {
    const quote = (value: string | number) => (/[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));
    const head = ['Customer', 'Item', 'Qty', 'Selling price ₹', ...shown.map(partName), 'Cost price ₹', ...(multi ? ['Profit per item ₹', 'Total profit ₹'] : ['Profit ₹']), 'Paid ₹', 'Pending ₹'];
    const lines = groups.flatMap((group) => group.rows.map((row) => [
      customers[row.buyerId]?.name ?? 'Customer', row.itemName, row.quantity, row.unitPriceMinor / 100,
      ...shown.map((part) => {
        const value = partValue(stepIn(row, part.column), part);
        return value === null ? '' : round4(value);
      }),
      costed(row) ? unitCost(row) / 100 : '',
      ...(multi ? [costed(row) ? round4((salesOf(row) - costOf(row)) / row.quantity / 100) : ''] : []),
      costed(row) ? (salesOf(row) - costOf(row)) / 100 : '', row.paidMinor / 100, row.pendingMinor / 100,
    ]));
    const csv = [head, ...lines].map((line) => line.map(quote).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    link.download = `${slug(title) || 'profit'}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const owing = groups.filter((group) => group.totals.pendingMinor > 0);
  // Items sold with no costs at all, once each - newest order's row stands for the item.
  const sheetOf = (listingId: string) => sheets.find((item) => item.listingId === listingId);
  const costingSheet = costing ? sheetOf(costing.listingId) : undefined;
  const hiddenCount = parts.filter((part) => hidden.includes(part.key)).length;
  const last = history[history.length - 1];
  const splitPart = split ? splitParts.find((part) => part.key === split.partKey) : undefined;
  // Ticked orders from a calculator without that field: left out of the split, and said so.
  const outside = split && splitPart ? split.base.filter((row) => split.picked.includes(row.rowId) && !fits(row, splitPart)).length : 0;
  const editRow = editing ? rows.find((row) => row.rowId === editing.rowId) : undefined;
  // The rupees of costs shown abroad: what "only what is paid" folds away.
  const conversions = parts.filter((part) => part.kind === 'inr' && parts.some((other) => other.column === part.column && other.kind !== 'inr'));

  /** A column's total over some orders: money adds up, a percentage or a rate per kg does not. */
  const columnTotal = (list: BookRow[], part: Part): string => {
    if (part.kind === 'percent' || part.kind === 'count' || (part.kind === 'amount' && part.unit.includes('/'))) return '';
    const sum = list.reduce((all, row) => all + (partValue(stepIn(row, part.column), part) ?? 0) * row.quantity, 0);
    return sum ? short(sum) : '';
  };

  return (
    <div className="stack" style={{ '--pbook-item-w': `${itemWidth}px` } as CSSProperties}>
      {/* Kept in sight while the sheet scrolls: a refused cell is usually far below the top. */}
      {failed && <div className="pbook__failed"><ErrorNotice message={failed} /></div>}

      {owing.length > 0 && (
        <section className="card card--pad stack pbook__owed">
          <b>Pending by customer</b>
          <ul>
            {owing.map((group) => (
              <li key={group.buyerId}>
                <a href={`#pbook-${group.buyerId}`}>{customers[group.buyerId]?.name ?? 'Customer'}</a>
                <span className="pbook__num">{money(group.totals.pendingMinor)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="pbook__tools">
        <button type="button" className="btn btn--ghost btn--sm" disabled={!last || Boolean(split)} onClick={undo}
          title={last ? `Undo: ${last.label}` : 'Nothing to undo'}>
          ↶ Undo{last ? <span className="pbook__undo">{last.label}</span> : null}
        </button>
        <button type="button" className={`btn btn--ghost btn--sm${showColumns ? ' is-on' : ''}`} onClick={() => setShowColumns((now) => !now)}>
          Columns{parts.some((part) => hidden.includes(part.key))
            ? ` · ${parts.filter((part) => hidden.includes(part.key)).length} hidden` : ''}
        </button>
        <button type="button" className={`btn btn--ghost btn--sm${split ? ' is-on' : ''}`}
          onClick={() => (split ? closeSplit(false) : openSplit())}>
          ⇄ Split a payment
        </button>
        {adding === null ? (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAdding('')}>＋ Cost column</button>
        ) : (
          <form className="pbook__addcol" onSubmit={(event) => { event.preventDefault(); addColumn(); }}>
            <input autoFocus={HAS_KEYBOARD} value={adding} maxLength={80} placeholder="e.g. Packing" aria-label="New cost column"
              onChange={(event) => setAdding(event.target.value)} onBlur={addColumn} />
          </form>
        )}
        <button type="button" className="btn btn--quiet btn--sm" onClick={download}>⬇ CSV</button>
        <InfoTip label="How this sheet works">
          <ul className="pbook__help">
            <li>Each number is the cost for one item, for that order only.</li>
            <li>Changes save when you tap out of a box. Enter goes to the box below.</li>
            <li>Tap ƒx to see how a cost is worked out.</li>
            <li>Type a cost price or a profit and the item price changes to fit.</li>
            <li>Changing the quantity or selling price here only changes this sheet. The buyer’s order stays the same.</li>
          </ul>
        </InfoTip>
      </div>

      {showColumns && (
        <div className="card card--pad pbook__cols">
          <span className="faint">What makes up the cost price. A hidden column still counts in it.</span>
          <div className="chips">
            {parts.map((part) => (
              <button key={part.key} type="button"
                className={`chip pbook__chip pbook__tone--${part.tone}${hidden.includes(part.key) ? '' : ' is-on'}`}
                aria-pressed={!hidden.includes(part.key)} onClick={() => toggleColumn(part.key)}>
                {hidden.includes(part.key) ? '○' : '●'} {partName(part)}
              </button>
            ))}
          </div>
          <div className="row">
            <button type="button" className="btn btn--quiet btn--sm" disabled={shown.length === parts.length}
              onClick={() => void commit('show all columns', [], { hidden: [] })}>Show all</button>
            <button type="button" className="btn btn--quiet btn--sm" disabled={conversions.every((part) => hidden.includes(part.key))}
              onClick={() => void commit('only what is paid', [], { hidden: [...new Set([...hidden, ...conversions.map((part) => part.key)])] })}>
              Only what is paid
            </button>
            <button type="button" className="btn btn--quiet btn--sm" disabled={shown.length === 0}
              onClick={() => void commit('hide all columns', [], { hidden: [...new Set([...hidden, ...parts.map((part) => part.key)])] })}>
              Hide all
            </button>
          </div>
        </div>
      )}

      {split && splitPart && (
        <form className="card card--pad pbook__split" onSubmit={(event) => { event.preventDefault(); closeSplit(true); }}>
          <div className="pbook__splitrow">
            <label className="field">
              <span>Field</span>
              <Select value={split.partKey} onChange={(event) => setSplit({ ...split, partKey: event.target.value })}>
                {splitParts.map((part) => <option key={part.key} value={part.key}>{partName(part)}</option>)}
              </Select>
            </label>
            <label className="field">
              <span>Paid</span>
              <span className={`pbook__money pbook__tone--${splitPart.tone}`}>
                <b>{sym(splitPart.currency)}</b>
                <input inputMode="decimal" autoFocus={HAS_KEYBOARD} value={split.amount} placeholder="0"
                  onChange={(event) => setSplit({ ...split, amount: event.target.value })} />
              </span>
            </label>
          </div>
          <div className="row">
            <button type="submit" className="btn btn--sm" disabled={splitChanges.length === 0}>Done</button>
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => closeSplit(false)}>Cancel</button>
            <span className="faint">
              Over the {plural(split.picked.length - outside, 'ticked order')}, by their {partName(splitPart)}
              {outside > 0 ? ` - ${outside} with another calculator ${outside === 1 ? 'has' : 'have'} no ${partName(splitPart)} and ${outside === 1 ? 'is' : 'are'} left out` : ''}
            </span>
          </div>
        </form>
      )}

      {hiddenCount > 0 && (
        <p className="notice notice--info pbook__hiddennote">
          {plural(hiddenCount, 'cost column')} hidden - {hiddenCount === 1 ? 'it still counts' : 'they still count'} in the cost price.{' '}
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => void commit('show all columns', [], { hidden: [] })}>
            Show {hiddenCount === 1 ? 'it' : 'them'}
          </button>
        </p>
      )}

      {groups.map((group) => {
        const who = customers[group.buyerId];
        const groupParts = partsOf(group.rows);
        return (
          <section key={group.buyerId} id={`pbook-${group.buyerId}`} className="card pbook__sheet">
            <header className="pbook__who">
              <span className="pbook__name">
                <PersonLink party={who ? { name: who.name, handle: who.handle } : { name: 'Customer', handle: null }}
                  className="inscard__title" bare />
              </span>
              <span className="pbook__whofacts">
                <span>Profit <b className={`pbook__num ${group.totals.profitMinor < 0 ? 'is-loss' : 'is-gain'}`}>{money(group.totals.profitMinor)}</b></span>
                <span className={group.totals.pendingMinor > 0 ? 'badge badge--warn' : 'badge badge--ok'}>
                  {group.totals.pendingMinor > 0 ? `${money(group.totals.pendingMinor)} pending` : 'Paid up'}
                </span>
              </span>
            </header>
            <div className="pbook__scroll">
              <table className="pbook__table">
                <thead>
                  <tr>
                    <th className="pbook__item">Item<ItemWidthHandle width={itemWidth} onWidth={setItemWidth} /></th>
                    <th>Qty</th>
                    <th>Selling price</th>
                    {groupParts.map((part) => (
                      <th key={part.key} className={`pbook__costhead pbook__tone--${part.tone}`}>
                        <span>
                          {part.column.label}{' '}
                          <b className="pbook__cur">{part.unit}</b>
                        </span>
                        <span className="pbook__headtools">
                          <button type="button" className="pbook__drop" aria-label={`Hide ${partName(part)}`}
                            title="Hide" onClick={() => toggleColumn(part.key)}>–</button>
                          {part.kind === 'inr' && part.column.key !== ITEM_PRICE.key && (
                            <button type="button" className={`pbook__drop${dropping === part.column.key ? ' is-asking' : ''}`}
                              aria-label={`Delete the ${part.column.label} column`} title="Delete" onClick={() => dropColumn(part.column)}
                              onBlur={() => setDropping((now) => (now === part.column.key ? null : now))}>
                              {dropping === part.column.key ? 'Delete?' : '✕'}
                            </button>
                          )}
                        </span>
                      </th>
                    ))}
                    <th>Cost price</th>
                    {multi && <th>Profit per item</th>}
                    <th>{multi ? 'Total profit' : 'Profit'}</th>
                    <th>Paid</th>
                    <th>Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row, at) => {
                    const profit = salesOf(row) - costOf(row);
                    const picked = split?.picked.includes(row.rowId) ?? false;
                    const opens = at === 0 || group.rows[at - 1]!.orderId !== row.orderId;
                    const lines = opens ? group.rows.filter((other) => other.orderId === row.orderId).length : 0;
                    return (
                      <Fragment key={row.rowId}>
                      {opens && (
                        <tr className="pbook__order">
                          <td colSpan={7 + groupParts.length}>
                            <span className="pbook__orderid">
                              <Link to={`/order/${row.orderId}`}>Order {orderCode(row.orderId)}</Link>
                              <small>
                                {new Date(row.placedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                                {lines > 1 ? ` · ${lines} items` : ''}
                              </small>
                            </span>
                          </td>
                        </tr>
                      )}
                      <tr className={picked ? 'is-picked' : undefined}>
                        <td className="pbook__item">
                          <div className="pbook__itemname">
                            {split && (
                              <input type="checkbox" className="pbook__pick" checked={picked} aria-label={`Include ${row.itemName}`}
                                onChange={() => setSplit({
                                  ...split,
                                  picked: picked ? split.picked.filter((id) => id !== row.rowId) : [...split.picked, row.rowId],
                                })} />
                            )}
                            <Link to={`/listing/${row.listingId}`} title={row.itemName}>{row.itemName}</Link>
                            {costed(row) && !split && (
                              <button type="button" className="pbook__costs" title="What it cost you"
                                aria-label={`What ${row.itemName} cost you`} onClick={() => setCosting(row)}>
                                <CalcIcon size={15} />
                              </button>
                            )}
                          </div>
                          <ItemWidthHandle width={itemWidth} onWidth={setItemWidth} row />
                          {mixed && <small className="pbook__calc">{sourceNames.get(row.rowId)}</small>}
                          {!costed(row) && !split && (
                            <button type="button" className="pbook__addcost" title="Add what this item cost you"
                              onClick={() => setCosting(row)}>
                              ＋ Add cost
                            </button>
                          )}
                          {row.own && !row.pieceId && !split && (
                            <button type="button" className="pbook__reset" title="Use the item’s costs again"
                              onClick={() => void commit(`reset ${row.itemName}`, [{ before: row, after: row, steps: null }])}>
                              ↺ item costs
                            </button>
                          )}
                        </td>
                        <td className={`pbook__cell${row.quantity !== row.orderQuantity ? ' is-own' : ''}`}
                          title={row.quantity !== row.orderQuantity ? `The order says ${row.orderQuantity}. Clear the cell to use it again.` : undefined}>
                          <NumberCell value={row.quantity} label={`Quantity for ${row.itemName}`} column="qty" places={0}
                            disabled={Boolean(split)} onCommit={(value) => typeQuantity(row, value)} />
                        </td>
                        <td className={`pbook__cell${row.unitPriceMinor !== row.orderUnitPriceMinor ? ' is-own' : ''}`}
                          title={row.unitPriceMinor !== row.orderUnitPriceMinor
                            ? `The order says ${money(row.orderUnitPriceMinor)}. Clear the cell to use it again.` : undefined}>
                          <NumberCell value={row.unitPriceMinor / 100} label={`Selling price for ${row.itemName}`} column="selling"
                            disabled={Boolean(split)} onCommit={(value) => typeSelling(row, value)} />
                        </td>
                        {groupParts.map((part) => {
                          const step = stepIn(row, part.column);
                          if (!fits(row, part)) {
                            return <td key={part.key} className={`pbook__cell pbook__na pbook__tone--${part.tone}`} title="Not in this order’s calculator" />;
                          }
                          const own = part.kind === 'amount' ? step?.formula?.currency
                            : part.kind === 'paid' && step?.formula ? paidCurrency(step.formula) : undefined;
                          return (
                            <td key={part.key} className={`pbook__cell pbook__tone--${part.tone}`}>
                              <NumberCell value={partValue(step, part)} label={`${partName(part)} for ${row.itemName}`}
                                column={part.key} places={part.kind === 'count' || part.kind === 'percent' ? 3 : 2}
                                prefix={own && own !== part.currency ? sym(own) : ''} disabled={Boolean(split)}
                                onCommit={(value) => typePart(row, part, value)} />
                              {part.kind === 'inr' && (
                                <button type="button" className={`pbook__fx${step?.formula ? ' has-formula' : ''}`}
                                  title="How this is worked out" disabled={Boolean(split)}
                                  onClick={() => setEditing({ rowId: row.rowId, column: part.column })}>ƒx</button>
                              )}
                            </td>
                          );
                        })}
                        <td className="pbook__cell">
                          <NumberCell value={costed(row) ? unitCost(row) / 100 : null} label={`Cost price for ${row.itemName}`} column="cost"
                            disabled={Boolean(split)} onCommit={(value) => typeCost(row, value)} />
                          <button type="button" className={`pbook__fx${stepIn(row, ITEM_PRICE)?.formula ? ' has-formula' : ''}`}
                            title="How the item price is worked out" disabled={Boolean(split)}
                            onClick={() => setEditing({ rowId: row.rowId, column: ITEM_PRICE })}>ƒx</button>
                        </td>
                        {multi && (
                          <td className={`pbook__cell pbook__profit${costed(row) ? (profit < 0 ? ' is-loss' : ' is-gain') : ''}`}>
                            <NumberCell value={costed(row) ? profit / row.quantity / 100 : null} label={`Profit per item for ${row.itemName}`}
                              column="itemprofit" negative disabled={Boolean(split)} onCommit={(value) => typeItemProfit(row, value)} />
                          </td>
                        )}
                        <td className={`pbook__cell pbook__profit pbook__profit--total${costed(row) ? (profit < 0 ? ' is-loss' : ' is-gain') : ''}`}>
                          <NumberCell value={costed(row) ? profit / 100 : null} label={`${multi ? 'Total profit' : 'Profit'} for ${row.itemName}`} column="profit"
                            negative disabled={Boolean(split)} onCommit={(value) => typeProfit(row, value)} />
                        </td>
                        <td className={`pbook__num${row.paidMinor === 0 ? ' is-zero' : ''}`} title="From the payments on the order - recorded on the order itself">{cell(row.paidMinor)}</td>
                        <td className={`pbook__num${row.pendingMinor > 0 ? ' is-owed' : ' is-zero'}`}
                          title={row.sentAt && row.pendingMinor > 0
                            ? 'Sent out unpaid: dispatched on trust, still owed by the buyer'
                            : (row.writtenOffMinor ?? 0) > 0 ? `Closed unpaid: ${money(row.writtenOffMinor ?? 0)} written off`
                              : 'What the buyer still owes on the order - recorded on the order itself'}>
                          {row.sentAt && row.pendingMinor > 0 && <DueIcon label="Sent out unpaid" />} {cell(row.pendingMinor)}
                        </td>
                      </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
                {group.rows.length > 1 && (
                  <tfoot>
                    <tr>
                      <td className="pbook__item">Total</td>
                      <td className="pbook__num">{group.rows.reduce((sum, row) => sum + row.quantity, 0)}</td>
                      <td className="pbook__num">{cell(group.totals.salesMinor)}</td>
                      {groupParts.map((part) => <td key={part.key} className="pbook__num">{columnTotal(group.rows, part)}</td>)}
                      <td className="pbook__num">{cell(group.totals.costMinor)}</td>
                      {multi && <td className="pbook__num" />}
                      <td className={`pbook__num pbook__profit--total ${group.totals.profitMinor < 0 ? 'is-loss' : 'is-gain'}`}>{cell(group.totals.profitMinor)}</td>
                      <td className="pbook__num">{cell(group.rows.reduce((sum, row) => sum + row.paidMinor, 0))}</td>
                      <td className="pbook__num">{cell(group.totals.pendingMinor)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        );
      })}

      {costing?.pieceId && (
        // One piece of an order of several: its costs are that order line's own, never the item's.
        <ItemCostDialog listingId={costing.listingId} title={costing.itemName}
          priceMinor={costing.orderUnitPriceMinor} shop={shop}
          sheet={{ templateId: costing.templateId, templateName: costing.templateName, steps: costing.steps }}
          note="one item in this order. These costs count for this item only."
          onClose={() => setCosting(null)}
          onSave={(draft) => commit(`costs for ${costing.itemName}`, [{
            before: costing,
            after: { ...costing, steps: draft?.steps ?? [], own: Boolean(draft), templateId: draft?.templateId ?? null, templateName: draft?.templateName ?? null },
            steps: draft?.steps ?? null,
          }])}
          onSaved={() => setCosting(null)} />
      )}
      {costing && !costing.pieceId && (
        <ItemCostDialog listingId={costing.listingId} title={costing.itemName}
          priceMinor={costingSheet?.priceMinor ?? costing.orderUnitPriceMinor} sheet={costingSheet?.sheet} shop={shop}
          onClose={() => setCosting(null)}
          onSaved={(sheet) => {
            onItemCosts(costing.listingId, sheet);
            setCosting(null);
          }} />
      )}

      {editing && editRow && (
        <FormulaEditor row={editRow} column={editing.column} start={formulaOf(editRow, editing.column, rows, sourceFor(editRow))}
          onClose={() => setEditing(null)}
          onSave={(steps, label) => {
            save(`${editing.column.label} ${label} for ${editRow.itemName}`, editRow, steps);
            setEditing(null);
          }} />
      )}
    </div>
  );
}

/** One number cell, saved when you leave it; empty clears it. Enter goes to the same cell a row down. */
function NumberCell({ value, label, column, places = 2, prefix, disabled, negative = false, onCommit }: {
  value: number | null;
  label: string;
  /** Cells of one column share it, for Enter to find the next. */
  column?: string;
  places?: number;
  prefix?: string;
  disabled?: boolean;
  /** Whether it may go below nothing - a profit can be a loss. */
  negative?: boolean;
  /** False when the value was refused: the cell shows what it had. */
  onCommit: (value: number | null) => boolean | void;
}) {
  // Rounded to read; what is kept underneath stays exact unless the cell is typed over.
  const shown = value === null ? '' : String(Math.round(value * 10 ** places) / 10 ** places);
  const [text, setText] = useState(shown);
  const [typing, setTyping] = useState(false);
  useEffect(() => setText(shown), [shown]);
  // Read with its thousands marked, like every other figure on the sheet; typed in plain.
  const pretty = value === null ? '' : value.toLocaleString('en-IN', { maximumFractionDigits: places });
  const display = typing ? text : pretty;
  function commit() {
    const clean = text.replace(/[₹¥$€£,\s]/g, '');
    if (clean === shown) return;
    if (clean === '') {
      if (onCommit(null) === false) setText(shown);
      return;
    }
    const number = Number(clean.replace('−', '-'));
    if (!Number.isFinite(number) || (number < 0 && !negative)) return setText(shown);
    if (onCommit(number) === false) setText(shown);
  }
  function next(input: HTMLInputElement) {
    input.blur();
    if (!column) return;
    const all = [...document.querySelectorAll<HTMLInputElement>(`input[data-col="${CSS.escape(column)}"]`)];
    all[all.indexOf(input) + 1]?.focus();
  }
  return (
    <span className="pbook__numcell">
      {prefix ? <span className="pbook__cur">{prefix}</span> : null}
      <input className="pbook__input" inputMode="decimal" value={display} aria-label={label} placeholder="—" disabled={disabled}
        size={Math.max(3, display.length + 1)}
        data-col={column} onChange={(event) => setText(event.target.value)} onBlur={() => { setTyping(false); commit(); }}
        onFocus={(event) => { setTyping(true); setText(shown); const input = event.target; requestAnimationFrame(() => input.select()); }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') next(event.target as HTMLInputElement);
          if (event.key === 'Escape') { setText(shown); (event.target as HTMLInputElement).blur(); }
        }} />
    </span>
  );
}

/** A formula in pieces: numbers to type over, x, and the signs between. */
interface Token { text: string; kind: 'num' | 'x' | 'sign' }

function tokenize(expr: string): Token[] {
  return (expr.match(/\d*\.?\d+(?:e[+-]?\d+)?|x|X|\s+|./g) ?? []).map((text) => ({
    text,
    kind: /^\d*\.?\d+/.test(text) ? 'num' : /^x$/i.test(text) ? 'x' : 'sign',
  }));
}

const joined = (tokens: Token[]) => tokens.map((token) => token.text).join('').trim();
const SIGNS: Record<string, string> = { '*': '×', '/': '÷', '-': '−' };

/** A number typed inline in a sum, as wide as it is. */
function Term({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }) {
  return (
    <input className="pbook__term" inputMode="decimal" value={value} size={Math.max(2, value.length)} aria-label={label}
      onChange={(event) => onChange(event.target.value)} />
  );
}

/** One sum, laid out with its numbers to type over, x in its place, and what it comes to - then each step. */
function Sum({ tokens, onTokens, x, value, answer }: {
  tokens: Token[];
  onTokens: (tokens: Token[]) => void;
  /** What stands for x: the price as a box, or what came before. */
  x: ReactNode;
  /** x's value, for the working. */
  value: number | null;
  answer: ReactNode;
}) {
  const working = value === null ? [] : formulaWorking(joined(tokens), value) ?? [];
  return (
    <>
      <div className="pbook__sum">
        {tokens.map((token, at) => {
          if (token.kind === 'x') return <span key={at} className="pbook__x">{x}</span>;
          if (token.kind === 'num') {
            return (
              <Term key={at} value={token.text} label="A number in the formula"
                onChange={(text) => onTokens(tokens.map((entry, index) => (index === at ? { ...entry, text } : entry)))} />
            );
          }
          return token.text.trim() ? <span key={at} className="pbook__sign">{SIGNS[token.text] ?? token.text}</span> : null;
        })}
        <span className="pbook__sign">=</span>
        <b className="pbook__answer">{answer}</b>
      </div>
      {working.length > 1 && (
        <ol className="pbook__working">
          {working.map((line, at) => <li key={at}>{short(line.left)} {line.op} {short(line.right)} = <b>{short(line.value)}</b></li>)}
        </ol>
      )}
    </>
  );
}

const CURRENCIES = (current: string) => [...new Set([current, 'INR', ...COMMON_CURRENCIES])];
type Per = 'unit' | 'kg' | 'shipment';
const parse = (text: string) => {
  const value = Number(text.replace(/[,\s]/g, ''));
  return text.trim() !== '' && Number.isFinite(value) ? value : null;
};

/**
 * How a cost comes to its rupees, as its calculator line does it: the price
 * in the currency it is priced in - per unit, a rate × weight, or a shipment
 * charge shared - into the currency it is paid in, into rupees; or a
 * percentage of other costs or of the selling price. Every number there to
 * type over, each step worked out. Or a plain rupee amount instead. Only this
 * order changes - not the calculator.
 */
function FormulaEditor({ row, column, start, onClose, onSave }: {
  row: BookRow;
  column: Column;
  start: CostFormula | null;
  onClose: () => void;
  onSave: (steps: CostStep[], label: string) => void;
}) {
  const step = stepIn(row, column);
  const others = row.steps.filter((entry) => entry !== step);
  const [currency, setCurrency] = useState(start?.currency ?? 'INR');
  const [amount, setAmount] = useState(start ? String(round4(start.amount)) : step ? String(step.amountMinor / 100) : '');
  const [per, setPer] = useState<Per>(start?.perKg ? 'kg' : start?.shared ? 'shipment' : 'unit');
  const [count, setCount] = useState(String(start?.perKg ?? start?.shared ?? 1));
  const [via, setVia] = useState<{ currency: string; tokens: Token[] } | null>(
    start?.via ? { currency: start.via.currency, tokens: tokenize(start.via.expr) } : null);
  const [tokens, setTokens] = useState<Token[]>(() => tokenize(start?.expr ?? 'x'));
  const [percent, setPercent] = useState<{ text: string; ids: string[]; selling: PercentOf['selling'] } | null>(
    start?.percentOf ? { text: String(start.percentOf.percent), ids: percentIds(start.percentOf), selling: start.percentOf.selling ?? null } : null);
  const [writing, setWriting] = useState(false);
  const [fixedText, setFixedText] = useState(step ? String(step.amountMinor / 100) : '');

  const x = parse(amount);
  const howMany = parse(count);
  const share = parse(percent?.text ?? '');

  // The formula as it stands, put through the order's other costs so a percentage comes out.
  let draft: CostFormula | null = null;
  if (percent) {
    if (share !== null && share >= 0 && (percent.selling || percent.ids.length > 0)) {
      // Paid in the currency the cost already is, through the same sums.
      draft = {
        currency, amount: 0, ...(via ? { via: { currency: via.currency, expr: joined(via.tokens) } } : {}), expr: joined(tokens),
        percentOf: { percent: share, ...(percent.selling ? { selling: percent.selling } : { ids: percent.ids }) },
      };
    }
  } else if (x !== null && x >= 0 && (per === 'unit' || (howMany !== null && howMany > 0))) {
    draft = {
      currency, amount: round4(x),
      ...(per === 'kg' ? { perKg: howMany! } : per === 'shipment' ? { shared: howMany! } : {}),
      ...(via ? { via: { currency: via.currency, expr: joined(via.tokens) } } : {}),
      expr: joined(tokens),
    };
  }
  const settled = draft ? stepIn({ ...row, steps: withFormula(row, column, draft) }, column) : undefined;
  const result = settled?.formula ?? null;
  const base = result ? formulaBase(result) : null;
  const paid = result ? formulaPaid(result) : null;
  const works = Boolean(settled && result && paid !== null);
  const paidIn = result ? paidCurrency(result) : via?.currency ?? currency;
  const fixedRupees = parse(fixedText);
  const percentBase = percent && !percent.selling
    ? others.filter((entry) => percent.ids.includes(entry.id)).reduce((sum, entry) => sum + entry.amountMinor, 0) : 0;

  const priceBox = (
    <>
      {sym(currency)}
      <Term value={amount} label="Price" onChange={setAmount} />
    </>
  );

  return (
    <Modal title={`${column.label} · ${row.itemName}`} onClose={onClose}>
      <div className="stack pbook__formula">
        <div className="inssegs" role="tablist" aria-label="How this cost is worked out">
          <button type="button" role="tab" aria-selected={!percent} className={`inscat${!percent ? ' is-on' : ''}`}
            onClick={() => {
              if (!percent) return;
              setPercent(null);
              if (result) { setAmount(String(round4(result.amount))); setCurrency(result.currency); setTokens(tokenize(result.expr)); }
            }}>
            A price
          </button>
          <button type="button" role="tab" aria-selected={Boolean(percent)} className={`inscat${percent ? ' is-on' : ''}`}
            onClick={() => !percent && setPercent({ text: '10', ids: others.some((entry) => entry.id === 'item') ? ['item'] : [], selling: null })}>
            A percentage
          </button>
        </div>

        {percent ? (
          <div className="field">
            <span>Of</span>
            <div className="chips">
              {others.map((entry) => (
                <button key={entry.id} type="button" className={`chip${!percent.selling && percent.ids.includes(entry.id) ? ' is-on' : ''}`}
                  onClick={() => setPercent({
                    ...percent, selling: null,
                    ids: percent.ids.includes(entry.id) ? percent.ids.filter((id) => id !== entry.id) : [...percent.ids, entry.id],
                  })}>
                  {entry.label}
                </button>
              ))}
              <button type="button" className={`chip${percent.selling === 'on' ? ' is-on' : ''}`}
                onClick={() => setPercent({ ...percent, selling: percent.selling === 'on' ? null : 'on' })}>Selling price</button>
              <button type="button" className={`chip${percent.selling === 'inside' ? ' is-on' : ''}`}
                onClick={() => setPercent({ ...percent, selling: percent.selling === 'inside' ? null : 'inside' })}>
                Inside the selling price (GST)
              </button>
            </div>
            <div className="pbook__sum">
              <Term value={percent.text} label="Percent" onChange={(text) => setPercent({ ...percent, text })} />
              <span className="pbook__sign">% of</span>
              <span className="pbook__x">
                {percent.selling
                  ? `${money(row.unitPriceMinor)}${percent.selling === 'inside' ? ', tax inside' : ''}`
                  : result && result.currency !== 'INR' && share
                    ? `${sym(result.currency)}${short((result.amount * 100) / share)}`
                    : money(percentBase)}
              </span>
              <span className="pbook__sign">=</span>
              <b className="pbook__answer">{result ? `${sym(result.currency)}${short(result.amount)}` : '?'}</b>
            </div>
            {(currency !== 'INR' || via) && (
              <>
                {via && (
                  <div className="field">
                    <span className="pbook__step">Into {via.currency}</span>
                    <Sum tokens={via.tokens} onTokens={(next) => setVia({ ...via, tokens: next })}
                      x={<>{sym(currency)}{result ? short(result.amount) : '?'}</>} value={result?.amount ?? null}
                      answer={paid !== null ? `${sym(via.currency)}${short(paid)}` : '?'} />
                    {writing && (
                      <input className="pbook__exprinput" value={joined(via.tokens)} spellCheck={false} aria-label="Formula to the paid currency"
                        onChange={(event) => setVia({ ...via, tokens: tokenize(event.target.value) })} />
                    )}
                  </div>
                )}
                <div className="field">
                  <span className="pbook__step">Into ₹</span>
                  <Sum tokens={tokens} onTokens={setTokens}
                    x={<>{sym(paidIn)}{via ? (paid !== null ? short(paid) : '?') : result ? short(result.amount) : '?'}</>}
                    value={via ? paid : result?.amount ?? null}
                    answer={works && settled ? money(settled.amountMinor) : '?'} />
                  {writing ? (
                    <input className="pbook__exprinput" value={joined(tokens)} spellCheck={false} aria-label="Formula to rupees"
                      onChange={(event) => setTokens(tokenize(event.target.value))} />
                  ) : (
                    <button type="button" className="btn btn--quiet btn--sm pbook__rewrite" onClick={() => setWriting(true)}>
                      Change the formulas themselves
                    </button>
                  )}
                </div>
              </>
            )}
            <span className="field__hint">
              Follows what it is a percentage of{result && result.currency !== 'INR' ? `, in ${result.currency} like them` : ''}.
            </span>
          </div>
        ) : (
          <>
            <div className="pbook__formularow">
              <label className="field">
                <span>Priced in</span>
                <Select value={currency} onChange={(event) => setCurrency(event.target.value)}>
                  {CURRENCIES(currency).map((code) => <option key={code} value={code}>{code} {sym(code)}</option>)}
                </Select>
              </label>
              <label className="field">
                <span>Charged</span>
                <Select value={per} onChange={(event) => setPer(event.target.value as Per)}>
                  <option value="unit">Per item</option>
                  <option value="kg">By weight - rate × kg</option>
                  <option value="shipment">Per order - shared</option>
                </Select>
              </label>
            </div>

            {per !== 'unit' && (
              <div className="field">
                <span>{per === 'kg' ? 'Rate × weight' : 'Order charge, shared'}</span>
                <div className="pbook__sum">
                  <span className="pbook__x">{priceBox}</span>
                  <span className="pbook__sign">{per === 'kg' ? '/kg ×' : '÷'}</span>
                  <Term value={count} label={per === 'kg' ? 'Kg for one item' : 'Items in the order'} onChange={setCount} />
                  <span className="pbook__sign">{per === 'kg' ? 'kg' : 'items'} =</span>
                  <b className="pbook__answer">{base !== null ? `${sym(currency)}${short(base)}` : '?'}</b>
                </div>
              </div>
            )}

            {via && (
              <div className="field">
                <span className="pbook__step">
                  Paid in
                  <Select value={via.currency} aria-label="Paid in" onChange={(event) => setVia({ ...via, currency: event.target.value })}>
                    {CURRENCIES(via.currency).map((code) => <option key={code} value={code}>{code} {sym(code)}</option>)}
                  </Select>
                  <button type="button" className="btn btn--quiet btn--sm" onClick={() => setVia(null)}>Remove this step</button>
                </span>
                <Sum tokens={via.tokens} onTokens={(next) => setVia({ ...via, tokens: next })}
                  x={per === 'unit' ? priceBox : <>{sym(currency)}{base !== null ? short(base) : '?'}</>}
                  value={per === 'unit' ? x : base}
                  answer={paid !== null ? `${sym(via.currency)}${short(paid)}` : '?'} />
                {writing && (
                  <input className="pbook__exprinput" value={joined(via.tokens)} spellCheck={false} aria-label="Formula to the paid currency"
                    onChange={(event) => setVia({ ...via, tokens: tokenize(event.target.value) })} />
                )}
              </div>
            )}

            <div className="field">
              <span className="pbook__step">
                Into ₹
                {!via && (
                  <button type="button" className="btn btn--quiet btn--sm"
                    onClick={() => setVia({ currency: currency === 'USD' ? 'CNY' : 'USD', tokens: tokenize('x / 6.7') })}>
                    ＋ Paid in another currency
                  </button>
                )}
              </span>
              <Sum tokens={tokens} onTokens={setTokens}
                x={!via && per === 'unit' ? priceBox : <>{sym(paidIn)}{paid !== null ? short(paid) : '?'}</>}
                value={!via && per === 'unit' ? x : paid} answer={works && settled ? money(settled.amountMinor) : '?'} />
              {writing ? (
                <input className="pbook__exprinput" value={joined(tokens)} spellCheck={false} aria-label="Formula to rupees"
                  onChange={(event) => setTokens(tokenize(event.target.value))} />
              ) : (
                <button type="button" className="btn btn--quiet btn--sm pbook__rewrite" onClick={() => setWriting(true)}>
                  Change the formulas themselves
                </button>
              )}
            </div>
          </>
        )}

        <span className="field__hint">Only this order changes - the calculator stays as it is.</span>

        <div className="row">
          <button type="button" className="btn btn--sm" disabled={!draft || !works}
            onClick={() => draft && onSave(withFormula(row, column, draft), 'formula')}>
            Save
          </button>
          <button type="button" className="btn btn--quiet btn--sm" onClick={onClose}>Cancel</button>
        </div>

        <div className="pbook__static">
          <label className="field">
            <span>Or a fixed ₹ value, no formula</span>
            <span className="pbook__money">
              <b>₹</b>
              <input inputMode="decimal" value={fixedText} placeholder="0" onChange={(event) => setFixedText(event.target.value)} />
            </span>
          </label>
          <button type="button" className="btn btn--ghost btn--sm" disabled={fixedRupees === null || fixedRupees < 0}
            onClick={() => fixedRupees !== null && onSave(withCost(row, column, Math.round(fixedRupees * 100), null), 'fixed')}>
            Use fixed ₹
          </button>
        </div>
      </div>
    </Modal>
  );
}
