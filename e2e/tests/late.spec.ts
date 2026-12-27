import { expect, test } from './people';

/** A real post, not one of the grey ones drawn while it is on its way. */
const POST = '#root .discover__stream:not([aria-hidden]) .spost';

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

test('a read stuck behind a server still starting is asked again, once', async ({ page }) => {
  let asked = 0;
  // The first is never answered: the page's preload, which the app's own request rides.
  // An engine that sends those two apart has both stuck, and the ask after them is the second try.
  const started = Date.now();
  await page.route((url) => url.pathname === '/api/social/discover' && url.search === '?stream=1', async (route) => {
    asked += 1;
    if (Date.now() - started > 3500) await route.continue();
  });
  await page.goto('/discover');
  await expect(page.locator(POST).first()).toBeVisible({ timeout: 15_000 });
  const then = asked;
  await page.waitForTimeout(5000);
  expect(asked, 'answered, so not asked a third time').toBe(then);
});
