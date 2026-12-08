import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startShop, project } from './browser_helpers.mjs';

const shop = await startShop();
let browser;
const checks = [], errors = [];
const customer = { customer_name: 'Demo Reader', email: 'reader@example.test',
  address: '12 Fiction Lane', postal_code: '12345', city: 'Sample Town' };

async function checkoutPage() {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${shop.url}/#product/1`);
  await page.locator('#add-form button').click();
  await page.waitForFunction(() => document.querySelector('#cart-count').textContent === '1');
  await page.goto(`${shop.url}/#checkout`);
  await page.locator('#checkout-form').waitFor();
  return page;
}
async function fill(page, values = customer) {
  for (const [field, value] of Object.entries(values)) await page.locator('#'+field).fill(value);
}
async function submit(page) {
  const response = page.waitForResponse(r => r.url().endsWith('/api/checkout') && r.request().method() === 'POST');
  await page.locator('#checkout-form button').click();
  return await response;
}
async function check(name, run) {
  const page = await checkoutPage();
  try { await run(page); checks.push(name); console.log(`PASS ${name}`); }
  finally { await page.context().close(); }
}
async function successfulOrder(page, response) {
  const order = await response.json();
  assert.equal(response.status(), 201, JSON.stringify(order));
  await page.locator('.confirm-heading').waitFor();
  assert.equal(await page.locator('#cart-count').innerText(), '0');
  assert.equal(order.total_cents, 1890);
  for (const [field, value] of Object.entries(customer)) assert.equal(order[field], value);
  await page.reload();
  await page.locator('.confirm-heading').waitFor();
  const stored = await (await page.request.get(`${shop.url}/api/orders/${order.id}`)).json();
  for (const [field, value] of Object.entries(customer)) assert.equal(stored[field], value);
}

try {
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
  await check('Full names and ordinary surrounding spaces complete checkout', async page => {
    await fill(page, { ...customer, customer_name: '  Demo Reader  ', address: '  12 Fiction Lane  ' });
    await page.locator('[name="acknowledge_demo"]').check();
    await successfulOrder(page, await submit(page));
  });
  await check('Pasted leading and trailing tabs are trimmed and stored without padding', async page => {
    await fill(page, Object.fromEntries(Object.entries(customer).map(([field, value]) => [field, `\t ${value} \t`])));
    await page.locator('[name="acknowledge_demo"]').check();
    await successfulOrder(page, await submit(page));
  });
  await check('Whitespace-only names are rejected and a corrected form can be retried', async page => {
    await fill(page, { ...customer, customer_name: '   ' });
    await page.locator('[name="acknowledge_demo"]').check();
    const response = await submit(page);
    assert.equal(response.status(), 400);
    await page.locator('#form-error:not([hidden])').waitFor();
    assert.match(await page.locator('#form-error').innerText(), /Customer name/);
    assert.equal(await page.locator('#address').inputValue(), customer.address);
    assert.equal(await page.locator('#cart-count').innerText(), '1');
    await page.locator('#customer_name').fill(customer.customer_name);
    await successfulOrder(page, await submit(page));
  });
  await check('Native email and consent validation stop submission before the API', async page => {
    const posts = [];
    page.on('request', r => { if (r.url().endsWith('/api/checkout') && r.method() === 'POST') posts.push(r.url()); });
    await fill(page, { ...customer, email: 'reader@' });
    await page.locator('#checkout-form button').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'email');
    assert.equal(posts.length, 0);
    await page.locator('#email').fill(customer.email);
    await page.locator('#checkout-form button').click();
    assert.equal(await page.evaluate(() => document.activeElement.name), 'acknowledge_demo');
    assert.equal(posts.length, 0);
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.type), 'submit');
    const response = page.waitForResponse(r => r.url().endsWith('/api/checkout') && r.request().method() === 'POST');
    await page.keyboard.press('Enter');
    await successfulOrder(page, await response);
    assert.equal(posts.length, 1);
  });
  assert.deepEqual(errors, []);
  const out = path.join(project, 'verification', 'phase3', 'checkout');
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'browser-results.json'), JSON.stringify({
    result: 'PASS', checkedAt: new Date().toISOString(), browser: await browser.version(),
    checks, pageErrors: errors
  }, null, 2) + '\n');
  console.log(`${checks.length} checkout validation scenarios passed.`);
} finally {
  if (browser) await browser.close();
  await shop.close();
}
