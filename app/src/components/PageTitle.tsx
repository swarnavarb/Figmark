import { clip } from '@shared/clip';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/** What a screen is called when it draws no heading of its own. Most specific first. */
const NAMES: [RegExp, string][] = [
  [/^\/$/, 'Shop'],
  [/^\/discover/, 'Discover'],
  [/^\/social\/f\//, 'Forum'],
  [/^\/social\/c\//, 'Channel'],
  [/^\/social\/p\//, 'Post'],
  [/^\/social/, 'Social'],
  [/^\/messages\//, 'Messages'],
  [/^\/listing\//, 'Item'],
  [/^\/shop\/power-sale/, 'Power sale'],
  [/^\/shop/, 'Your shop'],
  [/^\/sell/, 'Sell'],
  [/^\/lot\//, 'Lot'],
  [/^\/order\//, 'Order'],
  [/^\/dispute\//, 'Dispute'],
  [/^\/disputes/, 'My disputes'],
  [/^\/services\/apply/, 'Open a store'],
  [/^\/services\/store/, 'Your store'],
  [/^\/services\/requests/, 'Request'],
  [/^\/services\/quotes/, 'Quote'],
  [/^\/services/, 'Services'],
  [/^\/open/, 'Open a business'],
  [/^\/purchases/, 'My Purchases'],
  [/^\/cart/, 'Your cart'],
  [/^\/wallet/, 'My wallet'],
  [/^\/quests/, 'Quests'],
  [/^\/me/, 'Profile'],
  [/^\/learn\/selling/, 'Selling on Figmark'],
  [/^\/learn\/buying/, 'Buying on Figmark'],
  [/^\/learn\/discover-social/, 'Discover and Social'],
  [/^\/learn/, 'Learn'],
  [/^\/legal/, 'Policies'],
  [/^\/pro/, 'Figmark Pro'],
  [/^\/fees/, 'Platform fees'],
  [/^\/shipping/, 'Shipping'],
  [/^\/track\//, 'Tracking'],
  [/^\/dna/, 'Product DNA'],
  [/^\/tags\//, 'Tag'],
];

/** The Sell console's sections, by their `?tab=`. */
const SHOP_TABS: Record<string, string> = {
  items: 'Listings', payments: 'Orders', orders: 'Orders', refunds: 'Refunds', lots: 'Lots', routes: 'Routes', engage: 'Engage',
  offers: 'Offers', loyalty: 'Loyalty cards', overview: 'Overview', insights: 'Insights', customers: 'Customers', itemdata: 'Items',
  operations: 'Operations', analytics: 'Money', profit: 'Real profit', calculator: 'Calculator', storefront: 'Storefront',
  templates: 'Quick fill', people: 'Crew', shipments: 'Shipments', grow: 'Grow', money: 'Money', data: 'Insights',
};

function nameOf(pathname: string, search: string): string {
  const name = NAMES.find(([at]) => at.test(pathname))?.[1] ?? (/^\/@?[\w.-]+$/.test(pathname) ? 'Profile' : 'Figmark');
  const section = pathname === '/shop' ? SHOP_TABS[new URLSearchParams(search).get('tab') ?? ''] : undefined;
  return section ? `${name}: ${section}` : name;
}

/**
 * Names the browser tab after the screen, and gives a screen that draws no
 * heading one that screen readers can land on. The screen's own <h1> wins as
 * soon as it is there, so an item's tab carries the item's name.
 */
export function PageTitle() {
  const { pathname, search } = useLocation();
  const fallback = nameOf(pathname, search);
  const [bare, setBare] = useState(false);

  // One address per page for search engines: `?tab=`, `?i=` and the rest are the same page.
  useEffect(() => {
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = `${window.location.origin}${pathname}`;
  }, [pathname]);

  useEffect(() => {
    let timer = 0;
    const read = () => {
      const heading = document.querySelector('main h1, .route-fade h1');
      const words = heading?.textContent?.trim().replace(/\s+/g, ' ');
      const title = words || fallback;
      document.title = title === 'Figmark' ? title : `${clip(title, 70)} · Figmark`;
      setBare(!heading);
    };
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(read, 150);
    };
    read();
    const page = document.querySelector('.route-fade')?.parentElement;
    const watch = page ? new MutationObserver(soon) : null;
    if (page) watch?.observe(page, { childList: true, subtree: true, characterData: true });
    return () => {
      window.clearTimeout(timer);
      watch?.disconnect();
    };
  }, [fallback, pathname]);

  return bare ? <h1 className="sr-only">{fallback}</h1> : null;
}

/**
 * Keeps this screen out of search results while it shows. The site answers
 * every address with 200, so "nothing here" has to be said in the page.
 */
export function useNoIndex(on = true) {
  useEffect(() => {
    if (!on) return;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [on]);
}
