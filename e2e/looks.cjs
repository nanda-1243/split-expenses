// Screenshots of the main screens in every look, light and dark, filled with a sample trip.
// Usage: npx expo start --web (port 8081), then: node e2e/looks.cjs   OUT=dir LOOKS=bahi,faces SCHEMES=light
// Play Store pictures (1080 x 2400): WIDTH=360 HEIGHT=800 SCALE=3 SCHEMES=light, then pick from OUT.
// Also checks, in each: no control inside another control, no text wider than the screen, no console errors.
const { chromium } = require('playwright');
const OUT = process.env.OUT ?? 'e2e/screenshots/looks';
const BASE = process.env.BASE ?? 'http://localhost:8081';
const LOOKS = (process.env.LOOKS ?? 'bahi,station,faces,silent,minimal,office,classic').split(',');
const SCHEMES = (process.env.SCHEMES ?? 'light,dark').split(',');
const NAMES = { bahi: 'Bahi khata', station: 'Station board', faces: 'Faces', silent: 'Silent', minimal: 'Minimal', office: 'Professional', classic: 'Classic' };
require('fs').mkdirSync(OUT, { recursive: true });

const day = (back) => new Date(Date.now() - back * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
const all = ['Priya', 'Asha', 'Ravi', 'Meera', 'Kabir', 'Dev'];
const row = (group, back, what, cat, total, payer, who, type = 'expense') => `${group},${day(back)},${what},${cat},${total},INR,${payer}=${total},${who.map((w) => `${w}=${total / who.length}`).join(';')},${type}`;
const trek = ['Priya', 'Asha', 'Meera'];
const CSV = [
  'group,date,description,category,amount,currency,paid_by,split,type',
  row('Manali Trek', 7, 'Volvo tickets', 'Travel', 10800, 'Priya', all),
  row('Manali Trek', 6, 'Trek package', 'Travel', 48000, 'Ravi', all),
  row('Manali Trek', 6, 'Shoes and bottles', 'Shopping', 3900, 'Priya', trek),
  row('Manali Trek', 5, 'Breakfast and chai', 'Food', 1260, 'Meera', all),
  row('Manali Trek', 3, 'Rental discount', 'Shopping', 600, 'Priya', trek, 'discount'),
  row('Manali Trek', 2, 'Dinner at Old Manali', 'Food', 2640, 'Asha', all),
  row('Manali Trek', 1, 'Cabs to Bhuntar', 'Transport', 3600, 'Kabir', all),
  row('Manali Trek', 7, 'Kabir deposit', 'Travel', 10000, 'Kabir', ['Ravi'], 'deposit'),
  row('Flat 402', 2, 'Rent', 'Rent', 24000, 'Nikhil', ['Priya', 'Nikhil', 'Sana']),
  row('Flat 402', 4, 'Groceries', 'Groceries', 3720, 'Priya', ['Priya', 'Nikhil', 'Sana']),
  row('Flat 402', 9, 'Electricity', 'Bills', 2580, 'Priya', ['Priya', 'Nikhil', 'Sana']),
].join('\n');

(async () => {
  const browser = await chromium.launch();
  const problems = [];
  async function run(scheme) {
    const ctx = await browser.newContext({ viewport: { width: Number(process.env.WIDTH ?? 390), height: Number(process.env.HEIGHT ?? 844) }, deviceScaleFactor: Number(process.env.SCALE ?? 1), colorScheme: scheme });
    ctx.setDefaultTimeout(20000);
    await ctx.route(`${BASE}/**`, async (route) => {
      // Fonts and pictures need no extra headers, and the dev server drops connections when all are proxied.
      if (['font', 'image'].includes(route.request().resourceType())) return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-opener-policy': 'same-origin' } });
    });
    const page = await ctx.newPage();
    let at = scheme;
    page.on('pageerror', (e) => problems.push(`${at}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/WebSocket connection/.test(m.text()) && problems.push(`${at}: ${m.text().slice(0, 300)}`));
    page.on('dialog', (d) => d.accept());
    const tap = (text) => page.locator(`text="${text}" >> visible=true`).first().click();
    const shot = async (name, full) => {
      at = name;
      await page.waitForTimeout(350);
      const bad = await page.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('button button, button [role="button"], [role="button"] button, [role="button"] [role="button"]')) if (el.offsetParent) out.push('nested control: ' + (el.getAttribute('aria-label') || el.textContent).slice(0, 40));
        const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 2) return true; return false; };
        for (const el of document.querySelectorAll('[dir="auto"], input')) { if (!el.offsetParent) continue; const r = el.getBoundingClientRect(); if (r.width && (r.right > innerWidth + 1 || r.left < -1) && !scrolls(el)) out.push('off screen: ' + (el.textContent || el.placeholder || '').slice(0, 40)); }
        return out.slice(0, 5);
      });
      bad.forEach((b) => problems.push(`${name}: ${b}`));
      await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
      if (full) {
        await page.evaluate(() => { const s = [...document.querySelectorAll('div')].filter((e) => e.offsetParent && e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)); s.at(-1)?.scrollBy(0, 620); });
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${OUT}/${name}-more.png` });
      }
    };
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 120000 });
    await tap('Get started');
    await page.getByText('Pick a look').waitFor();
    await shot(`${scheme}-onboarding-look`);
    await tap('Use this look');
    await page.getByLabel('Your name').fill('Priya');
    await tap('Continue');
    await tap('Just track my own spending');
    await page.goto(`${BASE}/import`);
    await page.getByLabel('CSV to import').fill(CSV);
    await page.locator('text=/^Import \\d+/ >> visible=true').first().click();
    await page.getByText('Imported', { exact: false }).first().waitFor();
    for (const look of LOOKS) {
      const n = (s) => `${look}-${scheme}-${s}`;
      await page.goto(`${BASE}/look`);
      await page.getByRole('radio', { name: NAMES[look] }).click();
      await shot(n('0-look'));
      await page.goto(BASE);
      await page.getByLabel('Settings').first().waitFor();
      await shot(n('1-home'), true);
      await page.goto(`${BASE}/groups`);
      await page.getByText('Manali Trek').first().waitFor();
      await shot(n('2-groups'));
      await page.getByText('Manali Trek').first().click();
      await page.getByLabel('Go back').first().waitFor();
      await shot(n('3-bills'), true);
      const url = page.url();
      await page.getByRole('tab', { name: 'Summary' }).first().click();
      await shot(n('4-summary'), true);
      await page.getByRole('tab', { name: 'Balances' }).first().click();
      await shot(n('5-balances'));
      await page.getByRole('tab', { name: 'Chat' }).first().click();
      await shot(n('6-chat'));
      await page.goto(`${BASE}/expense/new?groupId=${url.split('/group/')[1].split('?')[0]}`);
      await page.getByLabel('Amount').fill('2640');
      await page.getByPlaceholder('What was it for?').fill('Dinner at Old Manali');
      await shot(n('7-add'), true);
      await page.goto(`${BASE}/insights`);
      await page.getByText('Money flow').first().waitFor();
      await shot(n('8-insights'), true);
      await page.goto(`${BASE}/settings`);
      await page.getByText('Preferences').waitFor();
      await shot(n('9-settings'));
      await page.goto(`${BASE}/bills`);
      await page.getByRole('tab', { name: /Inbox/ }).waitFor();
      await shot(n('10-inbox'));
    }
    await ctx.close();
  }
  await Promise.all(SCHEMES.map(run));
  await browser.close();
  console.log(problems.length ? `PROBLEMS\n${[...new Set(problems)].slice(0, 25).join('\n')}` : 'LOOKS OK');
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error('LOOKS FAILED:', e.message.slice(0, 1200)); process.exit(1); });
