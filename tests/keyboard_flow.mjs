import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startShop, project } from './browser_helpers.mjs';

const shop = await startShop();
let browser;
const checks = [], errors = [];
const nextFrame = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function tabTo(page, selector) {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(s => document.activeElement?.matches(s), selector)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Could not reach ${selector} using Tab`);
}
async function hasFocus(page, selector) {
  assert.equal(await page.evaluate(s => document.activeElement?.matches(s), selector), true,
    `Expected keyboard focus on ${selector}`);
}
async function cartPage(extraBook = false) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${shop.url}/#product/1`);
  await page.locator('#add-form').waitFor();
  await tabTo(page, '#add-form button');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#cart-count').textContent === '1');
  if (extraBook) {
    await page.goto(`${shop.url}/#product/2`);
    await page.locator('#add-form').waitFor();
    await tabTo(page, '#add-form button');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#cart-count').textContent === '2');
  }
  await tabTo(page, '[data-nav="cart"]');
  await page.keyboard.press('Enter');
  await page.locator('#qty-1').waitFor();
  return page;
}
async function quantity(page, key = 'Tab', value = '2') {
  await tabTo(page, '#qty-1');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(value);
  await page.keyboard.press(key);
}
async function updated(page) {
  await page.waitForFunction(() => document.querySelector('.sum-total')?.textContent.includes('37.80'));
  await nextFrame(page);
}
async function check(name, run, extraBook = false) {
  const page = await cartPage(extraBook);
  try { await run(page); checks.push(name); console.log(`PASS ${name}`); }
  finally { await page.context().close(); }
}

try {
  browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
  await check('Tab continues from the next cart link after a quantity refresh', async page => {
    await quantity(page);
    await updated(page);
    await hasFocus(page, 'main a[href="#catalog"]');
    await page.keyboard.press('Tab');
    await hasFocus(page, 'a[href="#checkout"]');
  });
  await check('Shift+Tab retains the previous cart control after a quantity refresh', async page => {
    await quantity(page, 'Shift+Tab');
    await updated(page);
    await hasFocus(page, '[data-remove="1"]');
  });
  await check('Arrow-key quantity changes retain focus in the quantity input', async page => {
    await tabTo(page, '#qty-1');
    await page.keyboard.press('ArrowUp');
    await updated(page);
    await hasFocus(page, '#qty-1');
  });
  await check('A rejected quantity restores the value without restarting keyboard navigation', async page => {
    await quantity(page, 'Tab', '25');
    await page.locator('#toast.fail').waitFor();
    await page.waitForFunction(() => document.querySelector('#qty-1')?.value === '1');
    await hasFocus(page, 'main a[href="#catalog"]');
  });
  await check('Removing a book by keyboard moves focus to the remaining cart controls', async page => {
    await tabTo(page, '[data-remove="1"]');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !document.querySelector('[data-remove="1"]'));
    await hasFocus(page, '[data-remove="2"]');
  }, true);
  await check('Removing the last book focuses the empty-cart action', async page => {
    await tabTo(page, '[data-remove="1"]');
    await page.keyboard.press('Space');
    await page.locator('.empty').waitFor();
    await hasFocus(page, '.empty a[href="#catalog"]');
  });
  await check('A delayed cart refresh preserves the latest focus chosen in the header', async page => {
    let release, seen;
    const gate = new Promise(resolve => { release = resolve; });
    const requested = new Promise(resolve => { seen = resolve; });
    await page.route('**/api/cart/1', async route => { seen(); await gate; await route.continue(); });
    await quantity(page);
    await requested;
    await tabTo(page, '[data-nav="cart"]');
    release();
    await updated(page);
    await hasFocus(page, '[data-nav="cart"]');
  });
  await check('A delayed cart write cannot steal focus from the new checkout form', async page => {
    let release, seen;
    const gate = new Promise(resolve => { release = resolve; });
    const requested = new Promise(resolve => { seen = resolve; });
    await page.route('**/api/cart/1', async route => { seen(); await gate; await route.continue(); });
    await quantity(page);
    await requested;
    await tabTo(page, 'a[href="#checkout"]');
    await page.keyboard.press('Enter');
    release();
    await page.locator('#checkout-form').waitFor();
    await tabTo(page, '#customer_name');
    await page.keyboard.type('Demo Reader');
    await nextFrame(page);
    await hasFocus(page, '#customer_name');
    assert.equal(await page.locator('#customer_name').inputValue(), 'Demo Reader');
  });
  assert.deepEqual(errors, []);
  const out = path.join(project, 'verification', 'phase3');
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'keyboard-results.json'), JSON.stringify({
    result: 'PASS', checkedAt: new Date().toISOString(), browser: await browser.version(),
    viewport: '1280x900', checks, pageErrors: errors,
    limitation: 'Targeted keyboard regressions; not a full accessibility or screen-reader audit.'
  }, null, 2) + '\n');
  console.log(`${checks.length} keyboard scenarios passed.`);
} finally {
  if (browser) await browser.close();
  await shop.close();
}
