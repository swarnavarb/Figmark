import { expect, test } from './people';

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
    await expect(page.locator('#root .discover__stream .spost').first()).toBeVisible();
    await expect(deck).toHaveCount(1);
    const top = (await deck.boundingBox())!.y;
    answer();
    await expect(page.locator('#root .discrail').first()).toBeAttached();
    await expect(page.locator('#root .spotdeck__count')).toBeVisible();
    await expect(deck).toHaveCount(1);
    expect(Math.abs((await deck.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
  });
}

test('a read stuck behind a server still starting is asked again, and once is enough', async ({ page }) => {
  let asked = 0;
  await page.route((url) => url.pathname === '/api/social/discover' && url.search === '?stream=1', async (route) => {
    asked += 1;
    // The page's own preload and the app's request may each count: every one before the app asks again is stuck.
    if (route.request().headers()['cache-control'] === 'no-cache') await route.continue();
  });
  await page.goto('/discover');
  await expect(page.locator('#root .discover__stream .spost:not([aria-hidden])').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(3000);
  expect(asked).toBeLessThanOrEqual(3);
});
