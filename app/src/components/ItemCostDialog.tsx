import { useState } from 'react';
import type { ItemCostSheet } from '@shared/profit';
import { ApiRequestError, api } from '../api';
import { CostSheetField, type CostSheetDraft } from './CostSheetField';
import { ErrorNotice, Modal } from './ui';

/**
 * An item's costs, after it is listed: the same cost sheet the sell form has -
 * fill from a calculator, then change, remove or add any step - in a dialog,
 * saved onto the item. Opened from the profit book for an item sold without
 * costs, and from the item's own page by its seller.
 *
 * Saved here, the costs are the item's: every order of it that has no costs of
 * its own in the profit book counts them from now on.
 *
 * With `onSave`, the caller keeps the costs somewhere else instead - one piece
 * of an order of several, whose costs are that order line's own - and `note`
 * says so in place of the line about every order of the item.
 */
export function ItemCostDialog({ listingId, title, priceMinor, sheet, shop, note, onSave, onClose, onSaved }: {
  listingId: string;
  title: string;
  /** Percentages of the selling price, and the profit line, are worked out at this price. */
  priceMinor: number;
  sheet: ItemCostSheet | CostSheetDraft | null | undefined;
  shop?: string;
  /** In place of "Every order of this item counts these costs…". */
  note?: string;
  /** Saves the draft somewhere other than the item; the dialog closes when it settles. */
  onSave?: (draft: CostSheetDraft | null) => Promise<void>;
  onClose: () => void;
  onSaved: (sheet: ItemCostSheet | null) => void;
}) {
  const [draft, setDraft] = useState<CostSheetDraft | null>(
    sheet?.steps.length ? { templateId: sheet.templateId, templateName: sheet.templateName, steps: sheet.steps } : null,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const had = Boolean(sheet?.steps.length);
  const changed = JSON.stringify(draft?.steps ?? []) !== JSON.stringify(sheet?.steps ?? []);

  async function save() {
    setBusy(true);
    setFailed(null);
    try {
      if (onSave) {
        await onSave(draft);
        onClose();
        return;
      }
      const saved = await api.saveCostSheet(listingId, draft, shop);
      onSaved(saved.sheet);
    } catch (err) {
      setFailed(err instanceof ApiRequestError ? err.message : 'Could not save the costs. Try again.');
      setBusy(false);
    }
  }

  return (
    <Modal title={had ? 'What it cost you' : 'Add what it cost you'} layout="panel" onClose={onClose}>
      <div className="stack">
        <p className="faint" style={{ margin: 0 }}>
          <b>{title}</b> - {note ?? 'per item, as when listing it. Every order of this item counts these costs, unless the profit book has its own for that order.'}
        </p>
        <CostSheetField value={draft} onChange={setDraft} sellingPriceMinor={priceMinor} shop={shop} collapsible={false} />
        {failed && <ErrorNotice message={failed} />}
        <div className="row">
          <button type="button" className="btn btn--sm" disabled={busy || !changed} onClick={() => void save()}>
            {busy ? 'Saving…' : had && !draft ? 'Remove the costs' : 'Save costs'}
          </button>
          <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
