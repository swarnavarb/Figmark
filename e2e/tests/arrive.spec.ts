import { expect, MEERA, person, test } from './people';

test('somebody new makes an account', async ({ page }) => {
  await page.goto('/me');
  const sheet = page.getByRole('dialog', { name: 'Sign in or create an account' });
  await sheet.getByRole('tab', { name: 'Create account' }).click();
  await sheet.getByRole('textbox', { name: 'Your name', exact: true }).fill('Nisha Rao');
  await sheet.getByRole('textbox', { name: /^Email/ }).fill(`nisha.${test.info().project.name}.${Date.now()}@example.com`);
  await sheet.getByRole('textbox', { name: /^Password/ }).fill('shelf-of-robots-42');
  await sheet.getByRole('checkbox').first().check();
  await sheet.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Nisha Rao' })).toBeVisible();
  // Still signed in after a refresh.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nisha Rao' })).toBeVisible();
});

test('a guest who presses Buy is asked to sign in, and stays on the item', async ({ page }) => {
  await page.goto('/listing/lst_my_cards');
  await page.getByRole('button', { name: /^Buy now/ }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in or create an account' })).toBeVisible();
  await expect(page).toHaveURL(/\/listing\/lst_my_cards/);
});

test('a guest who opens Sell sees what selling here is like, and signs up from there', async ({ page }) => {
  await page.goto('/discover');
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Sell' }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Why sell on Figmark?');
  const sheet = page.getByRole('dialog', { name: 'Sign in or create an account' });
  await expect(sheet).toBeHidden();

  // The demo plays by itself, and stops when asked.
  const film = page.locator('.sfilm').first();
  await expect(film).toHaveAttribute('data-step', '2');
  await film.getByRole('button', { name: /^Pause demo/ }).click();
  const step = await film.getAttribute('data-step');
  await page.waitForTimeout(2000);
  await expect(film).toHaveAttribute('data-step', step!);

  // Picking a reason shows its demo; reading down a main feature moves its demo along.
  const paid = page.getByRole('button', { name: /^A direct way to get paid/ });
  await paid.click();
  await expect(paid).toHaveAttribute('aria-pressed', 'true');
  const helper = page.getByRole('button', { name: /^An assistant/ });
  await helper.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight * 0.6));
  await expect(helper).toHaveAttribute('aria-pressed', 'true');
  await expect(film).toBeInViewport({ ratio: 0.9 });
  const drops = page.locator('#sell-drops');
  const line = drops.getByRole('button', { name: /^Line up to 30 items/ });
  await line.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight * 0.6));
  await expect(line).toHaveAttribute('aria-pressed', 'true');
  await expect(drops.locator('.sfilm')).toBeInViewport({ ratio: 0.9 });

  // One tick on the lot reaches every buyer in it.
  const lots = page.locator('#sell-lots');
  await lots.locator('.selllot').scrollIntoViewIfNeeded();
  while (await lots.getByRole('button', { name: 'Tick “Reached India”' }).count() === 0) await lots.getByRole('button', { name: /^Tick/ }).click();
  await lots.getByRole('button', { name: 'Tick “Reached India”' }).click();
  await expect(lots.getByRole('listitem').filter({ hasText: 'In India, posting soon' })).toHaveCount(3);

  // A question put to Insights shows its answer.
  const dig = page.locator('#sell-insights');
  await dig.getByRole('button', { name: 'Shipments' }).click();
  await dig.getByRole('button', { name: 'What do I need to pack?' }).click();
  await expect(dig.getByText('14 boxes')).toBeVisible();

  // The buttons over the list go to their part of it, and leave the rest in place.
  await page.getByRole('navigation', { name: 'More features' }).getByRole('button', { name: 'Trust' }).click();
  await expect(page.getByRole('heading', { name: 'Be the seller people trust' })).toBeInViewport();
  await expect(page.locator('.sellb__item')).toHaveCount(20);

  await page.getByRole('button', { name: 'Start selling' }).first().click();
  await expect(sheet.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'true');
  await sheet.getByRole('tab', { name: 'Sign in' }).click();
  await sheet.getByRole('textbox', { name: /^Email/ }).fill('demo@figmark.in');
  await sheet.getByRole('textbox', { name: /^Password/ }).fill('figmark123');
  await sheet.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('.sellb')).toHaveCount(0);
  await expect(page).toHaveURL(/\/shop/);
});

test('Discover is on the screen before the app is, and the app takes over in place', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/assets\/main-.*\.js/, async (route) => { await held; await route.continue(); });
  await page.goto('/discover', { waitUntil: 'commit' });

  const first = page.locator('#boot .dischero__title');
  await expect(first).toBeVisible();
  const before = await first.boundingBox();

  release();
  await expect(page.locator('#boot')).toHaveCount(0);
  const title = page.locator('#root .dischero__title');
  await expect(title).toBeVisible();
  const after = await title.boundingBox();
  // The same place to within a pixel or two: anything more is seen as a jump.
  expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(after!.x - before!.x)).toBeLessThanOrEqual(2);
  await expect(page.locator('.discover__stream .spost').first()).toBeVisible();
});

test('a tab named in the address opens on that tab', async ({ page }) => {
  await page.goto('/discover?lens=debates');
  await expect(page.locator('#boot')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Debates', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

// Safari colours the bar under the clock from theme-color and from what is
// pinned at the top edge. Real iPhones still need a look: no test sees that bar.
for (const [path, colour] of [['/discover', '#8B2FC9'], ['/services', '#3A8C4E']] as const) {
  test(`the top edge of ${path} is in its section's colour`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('#boot')).toHaveCount(0);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', new RegExp(colour, 'i'));
    await expect(page.locator('#root .topstrip')).toHaveCount(1);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, 'nothing sticks out sideways').toBeLessThanOrEqual(0);
  });
}

test('Learn opens a tour of selling, buying, and Discover and Social', async ({ page }) => {
  await page.goto('/learn');
  const blocks = page.getByRole('list', { name: 'See what Figmark can do' });
  for (const [name, path, first] of [
    ['Why buy on Figmark?', '/learn/buying', 'Find items'],
    ['Why sell on Figmark?', '/learn/selling', 'Payments'],
    ['Why use Discover and Social?', '/learn/discover-social', 'Discover'],
  ] as const) {
    await blocks.getByRole('link', { name }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    // Its first demo plays without being asked.
    await expect(page.locator('.sfilm').first()).toHaveAttribute('data-step', '2');
    // The bar goes to a part and marks it.
    const go = page.getByRole('navigation', { name: / features$/ }).first().getByRole('button', { name: first, exact: true });
    await go.click();
    await expect(go).toHaveAttribute('aria-current', 'true');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/learn$/);
  }
  // A guide's own tab carries the block about it, and only that one.
  await page.goto('/learn?tab=buy');
  await expect(blocks.getByRole('link')).toHaveCount(1);
  await expect(blocks.getByRole('link', { name: 'Why buy on Figmark?' })).toBeVisible();
});

test('reading a guide cuts its ties and sets its toy free, and is remembered', async ({ page }) => {
  await page.goto('/learn?tab=quests');
  await expect(page.getByText('0 of 8 free')).toBeVisible();
  const parts = page.locator('.learn__part');
  const count = await parts.count();
  expect(count).toBeGreaterThan(1);
  for (let n = 0; n < count; n += 1) {
    // One part is open at a time: cutting its tie closes it and opens the next.
    await expect(parts.nth(n).getByRole('button', { expanded: true })).toBeVisible();
    await parts.nth(n).getByRole('button', { name: /^Got it, cut/ }).click();
  }
  await expect(page.getByText('I’m free! Thank you!')).toBeVisible();
  await expect(page.getByText('1 of 8 free')).toBeVisible();
  await page.getByRole('button', { name: /^Free .+ next$/ }).click();
  await expect(page).toHaveURL(/tab=help$/);
  await page.reload();
  await expect(page.getByText('1 of 8 free')).toBeVisible();
  // A link straight to a part opens it, wherever it is in the guide.
  await page.goto('/learn?tab=buy#protection');
  await expect(page.getByRole('button', { name: 'Direct payment and Buyer Protection', expanded: true })).toBeInViewport();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide, 'nothing sticks out sideways').toBeLessThanOrEqual(0);
});

test('the Shop goes on loading as it is scrolled, with nothing to press', async ({ browser, faults }) => {
  const page = await person(browser, MEERA, faults);
  // Short enough that the footer fills it more than four times over: jumping to the bottom goes well past the last item.
  await page.setViewportSize({ width: 390, height: 200 });
  // The next part is lost once, on the way: that is the one time there is something to press.
  let lost = 0;
  await page.route(/\/api\/feed\?.*after=/, async (route) => (lost++ === 0 ? route.abort() : route.continue()));
  await page.goto('/?sort=newest');
  const items = page.locator('.qgrid a[href*="/listing/"]');
  const different = () => items.evaluateAll((links) => new Set(links.map((link) => link.getAttribute('href')!.split('?')[0])).size);
  await expect(items.first()).toBeVisible();
  const toEnd = () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const again = page.getByRole('button', { name: /Try again/ });
  await expect(async () => { await toEnd(); await expect(again).toBeVisible({ timeout: 300 }); }).toPass();
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  expect(await different()).toBe(100);
  await again.click();
  await expect(async () => { await toEnd(); expect(await different()).toBeGreaterThan(100); }).toPass();
  await expect(again).toHaveCount(0);
  await page.context().close();
});

test('pressing the tab you are on goes back up to the top, and from there refreshes', async ({ browser, faults }) => {
  const page = await person(browser, MEERA, faults);
  // Short, so every one of these pages has somewhere to scroll to.
  await page.setViewportSize({ width: 390, height: 240 });
  const sections = page.getByRole('navigation', { name: 'Sections' });
  // Social from one of its other views too: the tab opens the feed, at its top.
  for (const [path, name] of [['/', 'Shop'], ['/discover', 'Discover'], ['/shop', 'Sell'], ['/social', 'Social'], ['/social?view=channels', 'Social']] as const) {
    await page.goto(path);
    const down = () => page.evaluate(() => window.scrollY);
    // Going down slides the bar away. From the top each time: a page still opening may miss the first.
    await expect(async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);
      await page.evaluate(() => window.scrollTo(0, 600));
      expect(await down(), `${path} scrolls`).toBeGreaterThan(200);
      await expect(page.locator('html')).toHaveAttribute('data-bars', 'hidden', { timeout: 500 });
    }).toPass({ timeout: 30_000 });
    // A little way up brings it back.
    await page.evaluate(() => window.scrollBy(0, -80));
    await expect(page.locator('html')).not.toHaveAttribute('data-bars', 'hidden');
    expect(await down()).toBeGreaterThan(100);
    await sections.getByRole('link', { name }).click();
    await expect.poll(down, { message: `${path} is back at its top` }).toBe(0);
    await expect(page).toHaveURL(new RegExp(`${path.split('?')[0]}$`));
    // At the top, the same press loads the page again.
    const loaded = page.waitForEvent('load');
    await page.evaluate(() => { (window as { before?: boolean }).before = true; });
    await sections.getByRole('link', { name }).click();
    await loaded;
    expect(await page.evaluate(() => 'before' in window), `${path} is a fresh load`).toBe(false);
    await expect(page).toHaveURL(new RegExp(`${path.split('?')[0]}$`));
  }

  // Not over a post half written: that stays as it is.
  await page.getByRole('button', { name: /^What's new/ }).click();
  await page.getByRole('textbox', { name: /^What's new/ }).fill('Half a thought');
  await page.evaluate(() => { (window as { before?: boolean }).before = true; window.scrollTo(0, 0); });
  await sections.getByRole('link', { name: 'Social' }).click();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => 'before' in window), 'the page was not loaded again').toBe(true);
  await expect(page.getByRole('textbox', { name: /^What's new/ })).toHaveValue('Half a thought');
  await page.context().close();
});
