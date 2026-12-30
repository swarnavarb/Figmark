import { expect, MEERA, person, test } from './people';

test('a tab opened with no signal says so, keeps the tabs, and opens once it is back', async ({ page, context }) => {
  await page.goto('/help');
  await expect(page.locator('#boot')).toHaveCount(0);
  await context.setOffline(true);
  const tabs = page.getByRole('navigation', { name: 'Sections' });
  await tabs.getByRole('link', { name: 'Sell' }).click();
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Discover' })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'Why sell on Figmark?' })).toBeVisible({ timeout: 30_000 });
});

test('a box opened with no signal leaves the page under it alone', async ({ browser, faults }) => {
  const page = await person(browser, MEERA, faults);
  const context = page.context();
  await page.goto('/social');
  const more = page.locator('.spost').getByRole('button', { name: 'More', exact: true }).first();
  await more.click();
  await context.setOffline(true);
  await page.getByRole('menuitem', { name: /Report now/ }).first().click();
  const box = page.getByRole('dialog', { name: 'You are offline' });
  await expect(box).toBeVisible();
  await expect(page.locator('.spost').first()).toBeAttached();
  await context.setOffline(false);
  await expect(page.getByRole('dialog', { name: /^Report/ })).toBeVisible({ timeout: 30_000 });
  await context.close();
});

test('a tab opened on a signal that carries nothing opens once it does', async ({ page }) => {
  await page.goto('/help');
  await expect(page.locator('#boot')).toHaveCount(0);
  // The phone says it is online all along.
  const nothing = /\/assets\/SellBenefits-|\/index\.html/;
  await page.route(nothing, (route) => route.abort());
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Sell' }).click();
  await expect(page.getByRole('heading', { name: 'This screen did not load' })).toBeVisible();
  await page.unroute(nothing);
  await expect(page.getByRole('heading', { name: 'Why sell on Figmark?' })).toBeVisible({ timeout: 30_000 });
});
