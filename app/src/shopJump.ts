/**
 * After a tap moves the shop console to another tab, bring that tab into
 * view: the tabs sit under the coach, so without this the page changed
 * off-screen and the tap looked like it did nothing.
 */
export function jumpToShopTabs(target?: string) {
  const scrollTo = (el: Element) => {
    const top = el.getBoundingClientRect().top + window.scrollY - 72;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };
  window.setTimeout(() => {
    const tabs = document.querySelector('[data-shop-tabs]');
    if (!target) { if (tabs) scrollTo(tabs); return; }
    // A block inside the tab loads after it opens: wait for it a little, else stop at the tabs.
    let tries = 0;
    const look = () => {
      const el = document.querySelector(target);
      if (el) return scrollTo(el);
      if (++tries < 25) return void window.setTimeout(look, 120);
      if (tabs) scrollTo(tabs);
    };
    look();
  }, 140);
}
