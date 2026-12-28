import { expect, test as base, type Browser, type Page } from '@playwright/test';

/** The demo world's people (test-fixtures/seed.ts). */
export const ARJUN = 'demo@figmark.in'; // runs the shop Arjun Collects
export const MEERA = 'meera@figmark.in'; // buys
const PASSWORD = 'figmark123';

export const PHOTO = new URL('../../app/public/og/figmark.jpg', import.meta.url).pathname;

/** Fails the test if a page of it throws, or the server answers with a 5xx. */
export function watch(page: Page, faults: string[]) {
  page.on('pageerror', (error) => {
    // How Safari's engine words a request cut off by leaving the page; the app catches it.
    if (/due to access control checks/.test(error.message)) return;
    // The same for a look in the browser's cache (readHandoff in Notifications.tsx, which catches it too).
    if (error.message === 'Context is stopped') return;
    // Safari's engine alone counts this as an error. A card in the grid changed height, which changed the
    // page's, which the band at the top also watches: the browser tells it a frame later.
    if (error.message === 'ResizeObserver loop completed with undelivered notifications.') return;
    faults.push(`page error on ${page.url()}: ${error.message}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 500) faults.push(`${response.status()} from ${response.url()}`);
  });
}

export const test = base.extend<{ faults: string[] }>({
  faults: [async ({ page }, use) => {
    const faults: string[] = [];
    watch(page, faults);
    await use(faults);
    expect(faults, 'nothing threw and nothing answered 5xx').toEqual([]);
  }, { auto: true }],
});

/** Somebody on a phone of their own, signed in through the sign-in page. */
export async function person(browser: Browser, email: string, faults: string[]): Promise<Page> {
  // Takes the project's phone, address and settings, as the `page` fixture does.
  const context = await browser.newContext(test.info().project.use);
  const page = await context.newPage();
  watch(page, faults);
  // Asks about older orders whenever it likes, over whatever is being done.
  const reviews = page.getByRole('dialog', { name: /pending review/ });
  await page.addLocatorHandler(reviews, () => reviews.getByRole('button', { name: 'Later' }).click());
  await page.goto('/me');
  const sheet = page.getByRole('dialog', { name: 'Sign in or create an account' });
  await sheet.getByRole('tab', { name: 'Sign in' }).click();
  await sheet.getByRole('textbox', { name: /email/i }).fill(email);
  await sheet.getByRole('textbox', { name: /^Password/ }).fill(PASSWORD);
  await sheet.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sheet).toBeHidden();
  return page;
}

export { expect };
