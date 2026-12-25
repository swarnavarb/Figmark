import { Icon } from './Icon';
import '../styles/StepLock.css';

/** The lock on a step that can never be taken out of a route, with why. */
export function StepLock({ why }: { why: string }) {
  return (
    <span className="steplock" role="img" aria-label={`Locked: ${why.toLowerCase()}`} title={why}><Icon name="lock" size={12} /></span>
  );
}
