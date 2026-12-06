import { Link } from 'react-router-dom';
import { Icon } from './Icon';

/**
 * The one way a seller opens a new lot, wherever they are: the shop's lot
 * tab, filing an order, shipping several together, listing an import. One
 * look everywhere, so "start a lot" is recognised at a glance.
 *
 * A button by default; give `to` and it is a link instead.
 */
export function NewLotButton({ note, onClick, to, disabled = false, fit = false, label = 'Create a new lot' }: {
  /** One line under the label: what happens next. */
  note?: string;
  onClick?: () => void;
  to?: string;
  disabled?: boolean;
  /** As wide as its words, for a page; full width (the default) for a dialog. */
  fit?: boolean;
  label?: string;
}) {
  const className = `silkcta newlot${fit ? ' newlot--fit' : ''}`;
  const body = (
    <>
      <span className="newlot__icon"><Icon name="plus" size={18} /></span>
      <span className="newlot__text">
        <span className="silkcta__label">{label}</span>
        {note && <span className="silkcta__note">{note}</span>}
      </span>
      <Icon name="right" size={16} className="newlot__go" />
    </>
  );
  if (to && !disabled) return <Link to={to} className={className}>{body}</Link>;
  return <button type="button" className={className} disabled={disabled} onClick={onClick}>{body}</button>;
}
