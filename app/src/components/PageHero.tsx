import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from './Icon';

/**
 * The head of a page opened from the profile menu: its mark, its name, a line
 * on what it is for, and an × that goes back where the person came from (or
 * home, when they landed here directly).
 */
export function PageHero({ icon, tone, title, children, aside }: {
  icon: IconName;
  tone: 'lime' | 'gold' | 'violet' | 'coral';
  title: string;
  /** A sentence or two under the title. */
  children?: ReactNode;
  /** Something small beside the words, like a count. */
  aside?: ReactNode;
}) {
  const navigate = useNavigate();
  const close = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/');
  };
  return (
    <header className={`pagehero pagehero--${tone}`}>
      <span className="pagehero__mark" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <div className="pagehero__text">
        <h1>{title}</h1>
        {children && <p>{children}</p>}
        {aside}
      </div>
      <button type="button" className="pagehero__close" aria-label={`Close ${title}`} title="Close" onClick={close}>
        <Icon name="close" size={18} />
      </button>
    </header>
  );
}
