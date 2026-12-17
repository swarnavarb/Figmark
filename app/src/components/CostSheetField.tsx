import { ProLock, useProLocked } from './Billing';
import { SkelBlock } from './PageSkeletons';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  COST_STAGES, STAGE_LABELS, calculateProfit, inrPerUnit, payCurrencyOf, paysVia, stepsFromResult, symbolOf,
  type CostStage, type CostStep, type ProfitInput, type ProfitResult, type ProfitTemplate,
} from '@shared/profit';
import { api } from '../api';
import { formatMoney, formatRupees } from '../format';
import { STAGE_TONES } from '../pages/ProfitCalculator';
import { CalcIcon } from './CalcIcon';
import { InfoTip } from './InfoTip';

import '../styles/FloatingCalc.css';
import { Select } from './Select';

/**
 * An item's costs (Pro), wherever an item is made or kept.
 *
 * One component for every place costs are entered - listing an item, a power
 * sale item, a private deal, and the item cost editor under Insights - so the
 * steps look and work the same everywhere. Fill from a calculator (only the
 * lines switched on there come across), then change, remove or add any step.
 */

export interface CostSheetDraft {
  templateId: string | null;
  templateName: string | null;
  steps: CostStep[];
}

let stepCounter = 0;
const newStepId = () => `own_${Date.now().toString(36)}_${(stepCounter += 1)}`;
const newStep = (label: string, stage: CostStage): CostStep => ({ id: newStepId(), label, stage, amountMinor: 0 });

export function CostSheetField({ value, onChange, sellingPriceMinor, shop, collapsible = true }: {
  value: CostSheetDraft | null;
  onChange: (next: CostSheetDraft | null) => void;
  /** Percentages of the selling price are worked out at this price. */
  sellingPriceMinor: number;
  shop?: string;
  /** Folded away behind a "PRO" line until opened - for forms with other work on them. */
  collapsible?: boolean;
}) {
  const locked = useProLocked('costs', shop);
  if (locked === null) return null;
  if (locked) return <ProLock feature="costs" inline title="What it cost you" />;
  return <CostSheetOpen value={value} onChange={onChange} sellingPriceMinor={sellingPriceMinor} shop={shop} collapsible={collapsible} />;
}

function CostSheetOpen({ value, onChange, sellingPriceMinor, shop, collapsible = true }: {
  value: CostSheetDraft | null;
  onChange: (next: CostSheetDraft | null) => void;
  sellingPriceMinor: number;
  shop?: string;
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible || Boolean(value));
  const [templates, setTemplates] = useState<ProfitTemplate[] | null>(null);
  const [pick, setPick] = useState('');
  const [input, setInput] = useState<ProfitInput>({ itemPrice: 0, quantity: 1, weightKg: 0, sellingPrice: 0 });

  useEffect(() => {
    if (!open || templates) return;
    void api.profitTemplates(shop).then((result) => {
      setTemplates(result.templates);
      const first = result.templates.find((entry) => entry.id === value?.templateId)
        ?? result.templates.find((entry) => entry.isDefault) ?? result.templates[0];
      if (first) setPick(first.id);
    }).catch(() => setTemplates([]));
  }, [open, templates, shop, value?.templateId]);

  const steps = value?.steps ?? [];
  const template = templates?.find((entry) => entry.id === pick);
  const total = steps.reduce((sum, step) => sum + step.amountMinor, 0);
  const profit = sellingPriceMinor - total;
  const worked = template ? { ...input, sellingPrice: sellingPriceMinor / 100 } : null;
  const preview = template && worked ? calculateProfit(template, worked) : null;

  const setSteps = (next: CostStep[]) =>
    onChange(next.length ? { templateId: value?.templateId ?? null, templateName: value?.templateName ?? null, steps: next } : null);
  const change = (at: number, patch: Partial<CostStep>) =>
    setSteps(steps.map((step, index) => (index === at ? { ...step, ...patch } : step)));

  function fill() {
    if (!template || !preview) return;
    const next = stepsFromResult(preview, template, input.itemPrice, worked ?? undefined);
    onChange(next.length ? { templateId: template.id, templateName: template.name, steps: next } : null);
  }

  // Folded away, what was entered stays: the switch only hides the box.
  if (!open) {
    return (
      <div className="costfield__open" role="button" tabIndex={0} onClick={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); } }}>
        <span className="costfield__openrow">
          <span><CalcIcon /> {steps.length ? 'What it cost you' : 'Add what it cost you'} <span className="probadge">PRO</span></span>
          <CostSwitch on={false} onToggle={() => setOpen(true)} />
        </span>
        <small>
          {steps.length
            ? `${formatMoney(total)} per unit · ${steps.length} step${steps.length === 1 ? '' : 's'} saved`
            : 'Tracks real profit per lot, item and customer'}
        </small>
      </div>
    );
  }

  return (
    <div className="costfield stack">
      <div className="costfield__head">
        <b><CalcIcon /> Costs per unit <span className="probadge">PRO</span></b>
        <span className="costfield__headtools">
          <InfoTip label="What adding a cost means">
            <div className="costfield__help">
              <p>Add what one piece of this item cost you, so Figmark can show your real profit: selling price minus cost.</p>
              <p><b>Calculator (recommended)</b> - set one up once with your item price, shipping, exchange rates and fees, and use it for every item. It works the costs out for you, then saves them on this item. If your rates change later, tap <b>Refill</b> to update them.</p>
              <p><b>Add another cost</b> - type an amount yourself, in rupees, for anything extra on this item, like a repair or special packaging. Or type all the costs yourself if you don’t use a calculator.</p>
              <p>After you save, every order of this item uses these costs.</p>
            </div>
          </InfoTip>
          {collapsible && <CostSwitch on onToggle={() => setOpen(false)} />}
        </span>
      </div>

      {templates === null ? <SkelBlock h={44} r={12} /> : templates.length > 0 ? (
        <div className="stack" style={{ gap: 10 }}>
          <label className="field">
            <span>Calculator</span>
            <Select value={pick} onChange={(e) => setPick(e.target.value)}>
              {templates.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </Select>
          </label>
          {template && (
            <>
              <CalcInputs template={template} input={input} onChange={setInput} shop={shop} />
              {preview && <CalcLines template={template} input={input} result={preview} />}
              <button type="button" className="btn btn--sm" style={{ justifySelf: 'start' }} onClick={fill}>
                {steps.length ? 'Refill with these costs' : 'Use these costs'}
              </button>
            </>
          )}
        </div>
      ) : steps.length === 0 ? (
        <div className="costfield__start stack">
          <b>Work out costs with a calculator <span className="costfield__rec">Recommended</span></b>
          <p className="faint">Set it up once with your item price, shipping, exchange rate and fees. Then every item fills in its costs for you.</p>
          <Link to="/shop?tab=calculator" state={shop ? { store: shop } : undefined} className="btn btn--sm" style={{ justifySelf: 'start' }}>
            Set up a calculator
          </Link>
          <p className="faint costfield__manual">
            Just this one item?{' '}
            <button type="button" className="textlink" onClick={() => setSteps([newStep('Item cost', 'buying')])}>Type the costs yourself</button>
          </p>
        </div>
      ) : (
        <span className="field__hint">
          Tip: <Link className="textlink" to="/shop?tab=calculator" state={shop ? { store: shop } : undefined}>set up a calculator</Link> to work these out for you on every item.
        </span>
      )}

      {value?.templateName && <span className="field__hint">Filled from “{value.templateName}” and saved on this item. If your rates change, tap Refill to update.</span>}
      {steps.map((step, at) => (
        <div key={step.id} className="pc__steprow">
          <span className={`pc__dot pc__dot--${STAGE_TONES[step.stage]}`} />
          <input aria-label="Step" value={step.label} onChange={(e) => change(at, { label: e.target.value })} />
          <Select aria-label="Stage" value={step.stage} onChange={(e) => change(at, { stage: e.target.value as CostStage })}>
            {COST_STAGES.map((stage) => <option key={stage} value={stage}>{STAGE_LABELS[stage]}</option>)}
          </Select>
          <label className="pc__stepamt">
            <span>₹</span>
            <input type="number" inputMode="decimal" min={0} step={0.01} aria-label="Amount per unit"
              value={step.amountMinor ? step.amountMinor / 100 : ''} placeholder="0"
              onChange={(e) => change(at, { amountMinor: Math.round((Number(e.target.value) || 0) * 100) })} />
          </label>
          <button type="button" className="btn btn--ghost btn--sm" aria-label={`Remove ${step.label}`}
            onClick={() => setSteps(steps.filter((_, index) => index !== at))}>✕</button>
        </div>
      ))}
      {(steps.length > 0 || (templates?.length ?? 0) > 0) && (
        <div className="costfield__row costfield__adds">
          <button type="button" className="btn btn--ghost btn--sm"
            onClick={() => setSteps([...steps, newStep(steps.length ? 'Other cost' : 'Item cost', steps.length ? 'selling' : 'buying')])}>
            ＋ Add another cost
          </button>
          {steps.length > 0 && (
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => onChange(null)}>Remove all costs</button>
          )}
        </div>
      )}
      {steps.length > 0 && (
        <>
          <div className="pc__line pc__line--total"><span>Cost per unit</span><span>{formatMoney(total)}</span></div>
          {sellingPriceMinor > 0 && (
            <div className={`pc__line pc__line--total${profit < 0 ? ' is-loss' : ''}`}>
              <span>Profit at {formatMoney(sellingPriceMinor)}</span>
              <span>{formatMoney(profit)} · {Math.round((profit / sellingPriceMinor) * 100)}%</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Every figure a calculator is worked from, as the calculator page asks for
 * them - price abroad, how many, weight, and the packed size when any of its
 * lines charges by volumetric weight. The selling price is left to the form
 * that holds this, when it has its own.
 */
export function CalcInputs({ template, input, onChange, withSelling = false, shop, onLeave }: {
  template: ProfitTemplate;
  input: ProfitInput;
  onChange: (next: ProfitInput) => void;
  withSelling?: boolean;
  /** Whose calculator it is, for the "Edit calculator" link. */
  shop?: string;
  /** Called before the link leaves - so a popup can close itself. */
  onLeave?: () => void;
}) {
  const set = (patch: Partial<ProfitInput>) => onChange({ ...input, ...patch });
  const sized = template.lines.some((line) => line.enabled && line.kind === 'per_kg' && line.volumetric);
  const num = (label: string, value: number | undefined, patch: (value: number) => Partial<ProfitInput>, step = 0.01) => (
    <label className="field">
      <span>{label}</span>
      <input type="number" inputMode="decimal" min={0} step={step} value={value ? value : ''} placeholder="0"
        onChange={(e) => set(patch(e.target.value === '' ? 0 : Number(e.target.value)))} />
    </label>
  );
  return (
    <>
      <div className="costfield__fill">
        {num(`Price abroad (${symbolOf(template.currency).trim()} ${template.currency})`, input.itemPrice, (itemPrice) => ({ itemPrice }))}
        {num('Units in this order', input.quantity, (quantity) => ({ quantity: Math.max(1, Math.round(quantity)) }), 1)}
        {num('Weight per unit (kg)', input.weightKg, (weightKg) => ({ weightKg }), 0.05)}
        {withSelling && num('Selling price (₹ each)', input.sellingPrice, (sellingPrice) => ({ sellingPrice }))}
      </div>
      {sized && (
        <div className="costfield__fill">
          {num('Length (cm)', input.lengthCm, (lengthCm) => ({ lengthCm }))}
          {num('Width (cm)', input.widthCm, (widthCm) => ({ widthCm }))}
          {num('Height (cm)', input.heightCm, (heightCm) => ({ heightCm }))}
        </div>
      )}
      <div className="costfield__row">
        <small className="faint">{rateText(template)} on “{template.name}”.</small>
        <EditCalcLink templateId={template.id} shop={shop} onLeave={onLeave} />
      </div>
    </>
  );
}

const round = (value: number, places = 2) => Number(value.toFixed(places));

/** The rates a calculator converts at, as one line: "1 USD = 6.7 CNY · 1 USD = ₹88". */
export function rateText(template: ProfitTemplate) {
  const pay = payCurrencyOf(template);
  const head = paysVia(template) ? `1 ${pay} = ${template.payRate} ${template.currency} · ` : '';
  return `${head}1 ${pay} = ₹${template.rate || 0}`;
}

/** Money in any currency, to the cent. */
export const moneyIn = (code: string, value: number) =>
  `${value < 0 ? '−' : ''}${code === 'INR' ? '₹' : symbolOf(code)}${Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * How the price becomes rupees, step by step: the price abroad, what the
 * supplier is paid (in their currency, with whatever they add to it), and that
 * in rupees, as a small receipt. A seller paying in dollars for a yuan price sees each hop, and
 * each rate, as the numbers they agreed.
 */
export function PriceRoute({ template, input, result }: { template: ProfitTemplate; input: ProfitInput; result: ProfitResult }) {
  const pay = payCurrencyOf(template);
  const via = paysVia(template);
  const toPay = (inr: number) => (template.rate > 0 ? inr / template.rate : 0);
  const buying = result.lines.filter((line) => line.stage === 'buying' && line.enabled && line.perItem !== 0);
  return (
    <div className="pc__route">
      <dl className="pc__receipt">
        <div>
          <dt>{via ? `${symbolOf(template.currency)}${input.itemPrice || 0} ÷ ${template.payRate}` : 'Item'}</dt>
          <dd>{moneyIn(pay, toPay(result.itemCost))}</dd>
        </div>
        {buying.map((line) => (
          <div key={line.id}><dt>+ {line.label}</dt><dd>{moneyIn(pay, toPay(line.perItem))}</dd></div>
        ))}
        <div className="is-sum">
          <dt>{moneyIn(pay, result.supplierPay)} × ₹{template.rate || 0}</dt>
          <dd>{moneyIn('INR', result.stages.buying)}</dd>
        </div>
      </dl>
    </div>
  );
}

const rupees = formatRupees;

/** Each line the seller switched on in that calculator, and what it comes to per item. */
export function CalcLines({ template, input, result }: { template: ProfitTemplate; input: ProfitInput; result: ProfitResult }) {
  return (
    <div className="calclines">
      {COST_STAGES.map((stage) => {
        const rows = result.lines.filter((line) => line.stage === stage && line.enabled);
        if (stage !== 'buying' && rows.length === 0) return null;
        return (
          <div key={stage} className="pc__stage">
            <div className="pc__stagehead">
              <span className={`pc__dot pc__dot--${STAGE_TONES[stage]}`} />
              <b>{STAGE_LABELS[stage]}</b>
              <span>{rupees(result.stages[stage])}</span>
            </div>
            {stage === 'buying' && (
              <div className="pc__line">
                <span>Item ({symbolOf(template.currency)}{input.itemPrice || 0} × ₹{round(inrPerUnit(template), 4)})</span>
                <span>{rupees(result.itemCost)}</span>
              </div>
            )}
            {rows.map((line) => (
              <div key={line.id} className="pc__line"><span>{line.label}</span><span>{rupees(line.perItem)}</span></div>
            ))}
          </div>
        );
      })}
      <div className="pc__line pc__line--total"><span>Landed cost per unit</span><span>{rupees(result.landed)}</span></div>
    </div>
  );
}

/**
 * Opens the calculator page on this calculator, with its rates and lines
 * ready to edit - for when a rate is out of date mid-listing.
 */
export function EditCalcLink({ templateId, shop, onLeave }: { templateId: string; shop?: string; onLeave?: () => void }) {
  return (
    <Link to={`/shop?tab=calculator&edit=${encodeURIComponent(templateId)}`} state={shop ? { store: shop } : undefined}
      className="btn btn--quiet btn--sm" onClick={onLeave}>
      ✏️ Edit calculator
    </Link>
  );
}

/** The slide switch that opens and folds the costs box. */
function CostSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={on ? 'Fold the costs away' : 'Open the costs'}
      className={`costswitch${on ? ' is-on' : ''}`}
      onClick={(event) => { event.stopPropagation(); onToggle(); }}>
      <span className="costswitch__knob" />
    </button>
  );
}
