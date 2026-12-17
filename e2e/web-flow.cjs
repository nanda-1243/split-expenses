// Usage: npx expo start --web (port 8081), then: node e2e/web-flow.cjs
// Requires the `playwright` package with Chromium (npm i -D playwright && npx playwright install chromium).
// End-to-end: create group -> multi-payer expense -> shares expense -> balances -> settle -> insights.
const { chromium } = require('playwright');
const OUT = process.env.OUT ?? 'e2e/screenshots';
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  // Dev server doesn't put COOP/COEP on the HTML document; add them (test harness only).
  await ctx.route('**/*', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-opener-policy': 'same-origin' } });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());

  const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
  const step = (s) => console.log('STEP', s);
  const body = () => page.innerText('body');

  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 });
  await page.getByText('Hisaab', { exact: true }).first().waitFor({ timeout: 60000 });
  console.log('isolated:', await page.evaluate(() => crossOriginIsolated));
  await shot('01-home-empty');

  step('set my name + UPI');
  await page.goto(`${BASE}/settings`);
  await page.getByText('Set your name').click();
  await page.getByPlaceholder('name@okicici').waitFor();
  const nameField = page.locator('input').first();
  await nameField.fill('Nanda');
  await page.getByPlaceholder('name@okicici').fill('nanda@okaxis');
  await page.getByText('Save', { exact: true }).click();
  await page.getByText('UPI: nanda@okaxis').waitFor();

  step('create group');
  await page.goto(`${BASE}/group/new`);
  await page.getByPlaceholder('Goa trip, Flat 302, …').fill('Goa Trip');
  await page.getByPlaceholder('Person 1 name').fill('Asha');
  await page.getByPlaceholder('UPI ID (optional) e.g. asha@okicici').first().fill('asha@okicici');
  await page.getByText('+ Add another person').click();
  await page.getByPlaceholder('Person 2 name').fill('Ravi');
  await shot('02-new-group');
  await page.getByText('Create group', { exact: true }).click();
  await page.getByText('Everyone is settled up ✓').waitFor();

  step('add multi-payer expense: Villa 9000 = me 6000 + Asha 3000, equal');
  await page.getByText('＋ Add expense').click();
  await page.getByLabel('Amount').fill('9000');
  await page.getByPlaceholder('What was it for?').fill('Villa stay');
  await page.getByText('Multiple people').click();
  await page.getByLabel('Paid by Asha').fill('3000');
  await page.getByLabel('Paid by You').fill('6000');
  await page.getByText('Split equally · ₹3,000.00/person').waitFor();
  await shot('03-add-expense-multipayer');
  await page.getByText('Save', { exact: true }).last().click();

  step('add shares expense: Dinner 1500 paid by Ravi, me 2 shares / Ravi 1, Asha 0');
  await page.getByText('＋ Add expense').click();
  await page.getByLabel('Amount').fill('1500');
  await page.getByPlaceholder('What was it for?').fill('Swiggy dinner');
  await page.locator('text="Ravi" >> visible=true').first().click();
  await page.locator('text="Shares" >> visible=true').first().click();
  await page.getByLabel('Shares for Asha').fill('0');
  await page.getByLabel('Shares for You').fill('2');
  await page.getByText('✓ Split adds up').waitFor();
  await shot('04-add-expense-shares');
  await page.getByText('Save', { exact: true }).last().click();

  step('verify balances: Ravi -> You 2000');
  await page.getByText('Ravi → You').waitFor();
  const t1 = await body();
  if (!t1.includes('₹2,000.00')) throw new Error('expected ₹2,000.00 debt\n' + t1);
  if (t1.includes('Asha →')) throw new Error('Asha should be settled');
  await shot('05-group-detail');

  step('settle via cash');
  await page.getByText('Settle', { exact: true }).click();
  await page.getByText('Ravi pays you').waitFor();
  await page.getByText('Request via UPI link').waitFor();
  await shot('06-settle');
  await page.getByText('Record cash payment').click();
  await page.getByText('Everyone is settled up ✓').waitFor();
  await shot('07-group-settled');

  step('home + insights');
  await page.goto(BASE);
  await page.getByText('Recent activity'.toUpperCase()).waitFor();
  await shot('08-home');
  const home = await body();
  console.log('HOME:', home.slice(0, 500).replace(/\n+/g, ' | '));
  await page.goto(`${BASE}/insights`);
  await page.getByText('BY CATEGORY').waitFor();
  await page.waitForTimeout(500);
  await shot('09-insights');
  const ins = await body();
  console.log('INSIGHTS:', ins.slice(0, 700).replace(/\n+/g, ' | '));
  // my share: villa 3000 + dinner 1000 = 4000
  if (!ins.includes('₹4,000.00')) throw new Error('expected My spend ₹4,000.00');

  step('edit settled expense (villa 9000 -> 9300) re-opens balances');
  await page.goto(BASE);
  await page.getByText('Groups', { exact: true }).last().click();
  await page.locator('text="Goa Trip" >> visible=true').first().click();
  await page.locator('text="Villa stay" >> visible=true').first().click();
  await page.getByLabel('Amount').fill('9300');
  await page.getByLabel('Paid by You').fill('6300');
  await page.getByText('Save changes').click();
  await page.getByText('Asha → You').waitFor();
  await page.getByText('Ravi → You').waitFor();
  await shot('10-reopened');

  console.log('ERRORS:', errors.filter((e) => !e.includes('DevTools')).slice(0, 10).join('\n') || 'none');
  console.log('E2E PASSED');
  await browser.close();
})().catch(async (e) => { console.error('E2E FAILED:', e.message.slice(0, 1500)); process.exit(1); });
