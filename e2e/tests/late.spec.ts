import type { Locator } from '@playwright/test';
import { expect, test } from './people';

/** A real post, not one of the grey ones drawn while it is on its way. */
const POST = '#root .discover__stream:not([aria-hidden]) .spost';

/** Where something is laid out: sections also slide in, which moves nothing else. */
const placeOf = (what: Locator) => what.evaluate((element) => {
  let top = 0;
  for (let node = element as HTMLElement | null; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
});

for (const slow of ['lists=1&finds=0', 'finds=1']) {
  test(`Discover draws one Spotlight, and moves nothing, when ${slow} answers last`, async ({ page }) => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => { answer = resolve; });
    await page.route((url) => url.pathname === '/api/social/discover' && url.search === `?${slow}`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/discover');
    // The Spotlight, or the place held for it: never both.
    const deck = page.locator('#root .spotdeck, #root .deckhold');
    // The posts never wait for either.
    await expect(page.locator(POST).first()).toBeVisible();
    await expect(deck).toHaveCount(1);
    const top = (await deck.boundingBox())!.y;
    answer();
    await expect(page.locator('#root .discrail').first()).toBeAttached();
    await expect(page.locator('#root .spotdeck__count')).toBeVisible();
    await expect(deck).toHaveCount(1);
    expect(Math.abs((await deck.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
  });
}

test("Discover's posts stay where they are when the products above them answer last", async ({ page }) => {
  let answer!: () => void;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route((url) => url.pathname === '/api/dna/trending', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/discover');
  await expect(page.locator(POST).first()).toBeVisible();
  // Every other section above the posts is in.
  await expect(page.locator('#root .distopics')).toBeVisible();
  await expect(page.locator('#root .spotdeck')).toBeVisible();
  const stream = page.locator('#root .discover__stream:not([aria-hidden])');
  const top = await placeOf(stream);
  answer();
  await expect(page.locator('#root .dnak__rail')).toBeVisible();
  // The row's text is a little taller or shorter from one browser to the next.
  expect(Math.abs(await placeOf(stream) - top)).toBeLessThanOrEqual(24);
});

/** Been here before, so Home opens as itself and not on the welcome tour. */
const beenHere = () => { window.localStorage.setItem('figmark.onboarded', '1'); };

test('Home holds the place of the items while they are read, and moves nothing when they come', async ({ page }) => {
  let answer!: () => void;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route((url) => url.pathname === '/api/feed', async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(beenHere);
  await page.goto('/');
  // The drops and the categories do not wait for the items.
  await expect(page.locator('#root .stage')).toBeVisible();
  await expect(page.locator('#root #catalogue')).toBeVisible();
  const heading = page.locator('#root .qrow__head');
  const top = await placeOf(heading);
  answer();
  await expect(page.locator('#root .qdrop')).toBeVisible();
  await expect(page.locator('#root .qloot').first()).toBeAttached();
  expect(Math.abs(await placeOf(heading) - top)).toBeLessThanOrEqual(2);
});

test('Home draws nothing under its loading skeleton, where it would be thrown up the page as that goes', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = { skeleton: false, both: false };
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (!document.querySelector('#root .psk-feed')) return;
      seen.skeleton = true;
      if (document.querySelector('#root .qrow__head')) seen.both = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.route((url) => url.pathname === '/api/home', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1800));
    await route.continue();
  });
  await page.addInitScript(beenHere);
  await page.goto('/');
  await expect(page.locator('#root .stage')).toBeVisible();
  await expect(page.locator('#root .qloot').first()).toBeAttached();
  expect(await page.evaluate(() => (window as unknown as { seen: object }).seen)).toEqual({ skeleton: true, both: false });
});

test('a read stuck behind a server still starting is asked again, once', async ({ page }) => {
  let asked = 0;
  // The first is never answered: the page's preload, which the app's own request rides.
  // An engine that sends those two apart has both stuck, and the ask after them is the second try.
  const started = Date.now();
  await page.route((url) => url.pathname === '/api/social/discover' && url.search === '?stream=1', async (route) => {
    asked += 1;
    if (Date.now() - started > 2500) await route.continue();
  });
  await page.goto('/discover');
  await expect(page.locator(POST).first()).toBeVisible({ timeout: 15_000 });
  const then = asked;
  await page.waitForTimeout(5000);
  expect(asked, 'answered, so not asked a third time').toBe(then);
});

test('Home asks for its shelves in one request, and again when it is stuck', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/(home|showcase|service-search|shops)/.test(path)) asked.push(path);
  });
  // The first is never answered.
  let stuck = true;
  await page.route((url) => url.pathname === '/api/home', async (route) => {
    if (stuck) stuck = false;
    else await route.continue();
  });
  await page.addInitScript(beenHere);
  await page.goto('/');
  await expect(page.locator('#root .qloot').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2000);
  expect(asked).toEqual(['/api/home', '/api/home']);
});

test('without that one request, each shelf asks for itself', async ({ page }) => {
  const asked = new Set<string>();
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/(showcase|service-search|shops)/.test(path)) asked.add(path);
  });
  await page.route((url) => url.pathname === '/api/home', (route) => route.fulfill({ status: 404, body: '{}' }));
  await page.addInitScript(beenHere);
  await page.goto('/');
  await expect(page.locator('#root .qloot').first()).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => [...asked].sort()).toEqual([
    '/api/service-search/artist', '/api/service-search/forwarder', '/api/shops/for-you', '/api/showcase/drops', '/api/showcase/lots',
  ]);
});
