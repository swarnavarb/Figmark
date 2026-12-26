import { useEffect, useState } from 'react';
import { BOOT_GONE } from './Preloader';

/** The welcome tour's ground (.wst in WelcomeStory.css; .boottop in public/boot/loader.css says it too). */
export const TOUR_GROUND = '#150F2E';

/**
 * What Safari colours the bar under the clock from (see .topstrip in the
 * stylesheet): the section's colour, or `colour` on a screen that has its own.
 * A new element for each `name`, and once the loading screen is off it: Safari
 * samples its status bar colour again when the bar at the top is replaced, but
 * not when its colour changes.
 */
export function TopStrip({ name = '', colour }: { name?: string; colour?: string }) {
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    const renew = () => setFresh((n) => n + 1);
    window.addEventListener(BOOT_GONE, renew);
    return () => window.removeEventListener(BOOT_GONE, renew);
  }, []);
  // A screen's own colour is only declared, never drawn over what is at its top.
  return <div key={`${name}-${colour ?? ''}-${fresh}`} className="topstrip" aria-hidden="true"
    style={colour ? { backgroundColor: colour, boxShadow: 'none' } : undefined} />;
}
