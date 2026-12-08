// Capture the real container endpoint. No generated screenshot substitutes.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const [base, output] = process.argv.slice(2);
if (!base || !output) throw new Error('Usage: node tests/deployed_screenshots.mjs BASE_URL OUTPUT');
const screenshots = path.join(output, 'screenshots');
await fs.mkdir(screenshots, {recursive:true});
const browser = await chromium.launch({headless:true,
  ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE}: {})});
try {
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  const healthResponse = await page.request.get(base+'/healthz');
  assert.equal(healthResponse.status(),200);
  const health = await healthResponse.json();
  await page.goto(base+'/#catalog');
  await page.locator('.book-card').first().waitFor();
  assert.equal(await page.locator('.book-card').count(),12);
  await page.screenshot({path:path.join(screenshots,'01-deployed-catalogue.png'),fullPage:true});
  await page.goto(base+'/#product/1');
  await page.locator('#add-form').waitFor();
  await page.locator('#add-form button').click();
  await page.waitForFunction(()=>document.querySelector('#cart-count').textContent==='1');
  await page.locator('[data-nav="cart"]').click();
  await page.locator('.cart-row').waitFor();
  assert.match(await page.locator('.sum-total').innerText(),/18.90/);
  await page.screenshot({path:path.join(screenshots,'02-deployed-cart.png'),fullPage:true});
  await page.locator('a[href="#checkout"]').click();
  await page.locator('#checkout-form').waitFor();
  for (const [field,value] of Object.entries({customer_name:'CI Demo Reader',email:'ci-reader@example.test',address:'12 Fiction Lane',postal_code:'12345',city:'Sample Town'})) {
    await page.locator('#'+field).fill(value);
  }
  await page.locator('[name="acknowledge_demo"]').check();
  await page.locator('#checkout-form button').click();
  await page.locator('.confirm-heading').waitFor();
  await page.screenshot({path:path.join(screenshots,'03-deployed-confirmation.png'),fullPage:true});
  await fs.writeFile(path.join(output,'screenshot-proof.json'),JSON.stringify({
    capturedAt:new Date().toISOString(),target:base,health,
    result:'PASS',checks:['catalogue has 12 products','cart total EUR 18.90','synthetic checkout confirmed'],
    screenshots:['01-deployed-catalogue.png','02-deployed-cart.png','03-deployed-confirmation.png']
  },null,2)+'\n');
  console.log('PASS: deployed catalogue, cart and synthetic checkout; three actual browser screenshots saved.');
} finally {
  await browser.close();
}
