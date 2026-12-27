// Taps through the tutorial in each look: the practice answers change as you tap, and nothing is saved.
// Usage: npx expo start --web (port 8081), then: node e2e/tutorial.cjs   (OUT=dir)
const { chromium } = require('playwright');
const OUT = process.env.OUT ?? 'e2e/screenshots/tutorial';
const BASE = process.env.BASE ?? 'http://localhost:8081';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  await Promise.all(
    [['bahi', 'Bahi khata', 'light'], ['station', 'Station board', 'light'], ['faces', 'Faces', 'dark']].map(async ([look, name, colorScheme]) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
      ctx.setDefaultTimeout(20000);
      await ctx.route(`${BASE}/**`, async (route) => {
        if (['font', 'image'].includes(route.request().resourceType())) return route.continue();
        const res = await route.fetch();
        await route.fulfill({ response: res, headers: { ...res.headers(), 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-opener-policy': 'same-origin' } });
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && !/WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 300)));
      const see = (t) => page.locator(`text=${t} >> visible=true`).first().waitFor();
      const tap = (t) => page.locator(`text="${t}" >> visible=true`).first().click();
      let n = 0;
      const shot = async () => { await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}/${look}-${++n}.png` }); };
      await page.goto(BASE, { waitUntil: 'networkidle', timeout: 120000 });
      await tap('Get started');
      await page.getByRole('radio', { name }).click();
      await tap('Use this look');
      await tap('Continue');
      await tap('Show me how it works');
      await see('Practise with a trip');
      await shot();
      await tap('Next');
      await see('"Asha and Ravi each owe you ₹2,000."');
      await page.getByRole('checkbox', { name: /^Ravi/ }).click();
      await see('"Asha owes you ₹3,000."');
      await shot();
      await page.getByRole('checkbox', { name: /^Ravi/ }).click();
      await tap('Next');
      await see('"Hotel"');
      await see('+₹4,000');
      await shot();
      await tap('Next');
      await page.getByLabel('Settle Ravi to You').click();
      await shot();
      await page.getByLabel('Settle Asha to You').click();
      await see('"Everyone is settled up"');
      await tap('Next');
      await see('You paid ₹6,000, but the trip cost you ₹2,800. You get ₹3,200 back.');
      await shot();
      await tap('Next');
      await shot();
      await tap('Next');
      await tap('Find the payment');
      await see('"₹450"');
      await tap('Add expense');
      await see('"Added"');
      await shot();
      await tap('Done');
      await see('Latest');
      const home = await page.innerText('body');
      if (/Asha|Hotel|450/.test(home)) throw new Error(`${look}: practice data reached the real ledger`);
      await page.goto(`${BASE}/settings`); // and again, from Settings
      await tap('Tutorial');
      await see('Practise with a trip');
      if (errors.length) throw new Error(`${look}: ${errors.slice(0, 4).join('\n')}`);
    }),
  );
  await browser.close();
  console.log('TUTORIAL OK');
})().catch((e) => { console.error('TUTORIAL FAILED:', e.message.slice(0, 900)); process.exit(1); });
