import { Link } from 'react-router-dom';
import type { PostTemplate } from '@shared/templates';

/** Where quick fills are written: their own tab in the shop console. */
export const QUICK_FILL_HOME = '/shop?tab=templates';
/** Set when Quick fill was opened from a listing or a live drop, to step back to it when done. */
export const QUICK_FILL_BACK = 'back';

/**
 * The shop's quick fills, one tap each, and the way to write or change one.
 *
 * The same list on a listing and on a live drop: a quick fill is written once,
 * in Sell → Quick fill, and used from either. Nothing is edited here - the
 * Add / edit button goes to where they are written, so there is one form for
 * them and not three slightly different ones.
 */
export function QuickFillPicker({ templates, value, onPick, onNone }: {
  templates: PostTemplate[];
  /** The template picked, or '' for none. */
  value: string;
  onPick: (template: PostTemplate) => void;
  onNone: () => void;
}) {
  /* In this tab: the listing and the live drop each keep what was typed for
     the visit, and `back=1` has Quick fill step back to them once it is saved. */
  const edit = value ? encodeURIComponent(value) : templates.length === 0 ? 'new' : null;
  return (
    <div className="qfill" role="radiogroup" aria-label="Quick fill">
      {templates.map((template) => (
        <button key={template.id} type="button" role="radio" aria-checked={value === template.id}
          className={`qfill__chip${value === template.id ? ' is-on' : ''}`}
          onClick={() => onPick(template)}>
          {template.name}
        </button>
      ))}
      {templates.length > 0 && (
        <button type="button" role="radio" aria-checked={!value}
          className={`qfill__chip qfill__chip--none${value ? '' : ' is-on'}`} onClick={onNone}>
          None
        </button>
      )}
      <Link to={`${QUICK_FILL_HOME}${edit ? `&edit=${edit}` : ''}&${QUICK_FILL_BACK}=1`}
        className="qfill__chip qfill__chip--edit">
        {templates.length === 0 ? '+ Add a quick fill' : '✎ Add / edit'}
      </Link>
    </div>
  );
}
