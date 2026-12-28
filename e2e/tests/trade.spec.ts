import type { Page } from '@playwright/test';
import { ARJUN, MEERA, PHOTO, expect, person, test } from './people';

const named = () => `Test figure ${test.info().project.name} ${Date.now()}`;

/** Arjun puts an item up for ₹450 and lands on its page. */
async function list(arjun: Page, title: string) {
  await arjun.goto('/sell');
  const stored = arjun.waitForResponse((response) => response.url().endsWith('/api/uploads') && response.request().method() === 'POST');
  await arjun.locator('input[type=file]').first().setInputFiles(PHOTO);
  // A WebP from a browser that can make one, and a JPEG from one that cannot: an
  // iPhone's Safari cannot, though its engine on a CI machine can. The small copy is a WebP from either.
  const kind = await arjun.evaluate(() => new Promise<string>((done) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    canvas.toBlob((blob) => done(blob?.type === 'image/webp' ? 'webp' : 'jpg'), 'image/webp', 0.8);
  }));
  if (test.info().project.name === 'android-chrome') expect(kind).toBe('webp');
  const { url, thumbUrl } = await (await stored).json() as { url: string; thumbUrl: string };
  expect(url).toMatch(new RegExp(`\\.${kind}$`));
  expect((await arjun.request.get(thumbUrl)).headers()['content-type']).toBe('image/webp');
  await arjun.getByRole('textbox', { name: 'Title' }).fill(title);
  // The photo is scanned on the phone first, with no way past it: 15 seconds and
  // more in Safari's engine on a CI machine.
  await arjun.getByRole('button', { name: '1 item to sell' }).click({ timeout: 60_000 });
  await arjun.getByLabel('Price (₹)').fill('450');
  await arjun.getByRole('button', { name: 'Action figure', exact: true }).click();
  await arjun.getByRole('button', { name: 'Loose, complete' }).click();
  await arjun.getByRole('button', { name: 'Official', exact: true }).click();
  await arjun.getByRole('textbox', { name: 'Description' }).fill('One figure with its stand, no flaws.');
  await arjun.getByLabel('Quickest (days)').fill('3');
  await arjun.getByLabel('Longest (days)').fill('6');
  await arjun.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(arjun).toHaveURL(/\/listing\//);
}

/**
 * The next order reaches Figmark, and its answer is lost on the way back. The
 * app sends it again with the same key, and is given the order already placed.
 */
async function loseFirstOrder(page: Page) {
  const keys: (string | undefined)[] = [];
  const placed: string[] = [];
  await page.route((url) => url.pathname === '/api/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    keys.push(route.request().headers()['idempotency-key']);
    const response = await route.fetch();
    const { order } = await response.json() as { order: { id: string } };
    placed.push(order.id);
    if (keys.length === 1) return route.abort('connectionreset');
    expect(keys[0], 'the same key both times').toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(placed[1], 'one order, not two').toBe(placed[0]);
    return route.fulfill({ response });
  });
}

/** Meera buys what is at `item`, pays Arjun directly and says so. Resolves to the order's address. */
async function buy(meera: Page, item: string, title: string, lost = false): Promise<string> {
  await meera.goto(item);
  await expect(meera.getByRole('heading', { name: title })).toBeVisible();
  if (lost) await loseFirstOrder(meera);
  await meera.getByRole('button', { name: /^Buy now/ }).click();
  await expect(meera).toHaveURL(/\/order\//);
  await meera.getByRole('button', { name: /^Buy directly/ }).click();
  await expect(meera.getByText('₹450').first()).toBeVisible();
  await meera.getByLabel('I have sent the payment').check();
  const tell = meera.getByRole('switch', { name: /Slide to tell the seller I paid/ });
  await expect(tell, 'not before there is a screenshot').toBeDisabled();
  await meera.getByLabel(/Screenshot of the payment/).setInputFiles(PHOTO);
  await expect(tell).toBeEnabled();
  // A slide for a finger; the keyboard's way is a press.
  await tell.press('Enter');
  await expect(meera.getByText(/Payment sent/).first()).toBeVisible();
  return new URL(meera.url()).pathname;
}

test('an item is listed, bought, paid for and sent', async ({ browser, faults }) => {
  const title = named();
  const [arjun, meera] = await Promise.all([person(browser, ARJUN, faults), person(browser, MEERA, faults)]);
  await list(arjun, title);
  const order = await buy(meera, new URL(arjun.url()).pathname, title);

  await test.step('Arjun says the money arrived', async () => {
    await arjun.goto(order);
    await expect(arjun.getByRole('heading', { name: title })).toBeVisible();
    await arjun.getByRole('button', { name: 'Did this payment arrive?' }).click();
    await arjun.getByRole('button', { name: 'Yes, it arrived' }).click();
    // It cannot be taken back, so it asks once more, with the amount.
    await arjun.getByRole('dialog', { name: 'Is ₹450 in your account?' }).getByRole('button', { name: 'Yes, I received it' }).click();
    await expect(arjun.getByText('Paid directly · not protected')).toBeVisible();
  });

  await test.step('and Meera is told', async () => {
    await meera.goto(order);
    await expect(meera.getByText('Paid — the seller has your payment')).toBeVisible();
  });

  await test.step('Arjun sends it', async () => {
    await arjun.getByRole('button', { name: 'Dispatched', exact: true }).click();
    const parcel = arjun.getByRole('dialog', { name: /Dispatch it/ });
    await parcel.getByLabel(/Courier name/).fill('Delhivery');
    await parcel.getByLabel(/AWB/).fill('1234567890');
    await parcel.getByRole('button', { name: /Mark dispatched/ }).click();
    await expect(parcel).toBeHidden();
    // Meera sees this in three minutes, once it can no longer be undone.
    await expect(arjun.getByText('1234567890').first()).toBeVisible();
  });
});

test('a payment the shop says never came can be disputed at once', async ({ browser, faults }) => {
  const title = named();
  const words = 'I sent it by UPI this morning, please check your account again.';
  const [arjun, meera] = await Promise.all([person(browser, ARJUN, faults), person(browser, MEERA, faults)]);
  await list(arjun, title);
  const order = await buy(meera, new URL(arjun.url()).pathname, title, true);

  await test.step('Arjun says it did not arrive', async () => {
    await arjun.goto(order);
    await arjun.getByRole('button', { name: 'Did this payment arrive?' }).click();
    await arjun.getByRole('button', { name: 'No, it has not' }).click();
    await arjun.getByLabel('What is wrong').fill('Nothing has reached my account.');
    await arjun.getByRole('button', { name: 'It has not arrived' }).click();
    await expect(arjun.getByLabel('What is wrong')).toBeHidden();
  });

  await test.step('Meera disputes it, and Arjun can read why', async () => {
    await meera.goto(order);
    await meera.getByRole('button', { name: /dispute|Something is wrong/i }).first().click();
    await meera.getByLabel('What happened').fill(words);
    await meera.getByRole('button', { name: /^Raise dispute/ }).click();
    await expect(meera).toHaveURL(/\/dispute\//);
    await expect(meera.getByText(words)).toBeVisible();
    await arjun.goto(new URL(meera.url()).pathname);
    await expect(arjun.getByText(words)).toBeVisible();
  });
});
