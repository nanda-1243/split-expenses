// Usage: npx expo start --web (port 8081), then: node e2e/web-flow.cjs   (BASE=http://localhost:8082 for another port)
// Requires the `playwright` package with Chromium (npm i -D playwright && npx playwright install chromium).
// End-to-end: onboarding -> create group -> multi-payer expense -> shares expense -> balances -> settle -> insights
// -> group tabs -> bills SMS inbox -> income -> search -> balances -> money flow -> account (local-only).
const { chromium } = require('playwright');
const OUT = process.env.OUT ?? 'e2e/screenshots';
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE ?? 'http://localhost:8081';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  // Dev server doesn't put COOP/COEP on the HTML document; add them (test harness only).
  await ctx.route('**/*', async (route) => {
    // Fonts and pictures need no extra headers, and the dev server drops connections when all are proxied.
      if (['font', 'image'].includes(route.request().resourceType())) return route.continue();
      const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-opener-policy': 'same-origin' } });
  });
  ctx.setDefaultTimeout(12000);
  const page = await ctx.newPage();
  const errors = [];
  let fxBlocked = false; // set once the test deliberately cuts off the exchange-rate service
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (fxBlocked && m.text() === 'Failed to load resource: net::ERR_FAILED') return; // the deliberate fx abort
    errors.push('console: ' + m.text());
  });
  page.on('dialog', (d) => d.accept());

  // Every screenshot doubles as an a11y gate: no interactive element nested inside another
  // (invalid HTML on web, and screen readers merge the two actions).
  const shot = async (n) => {
    const nested = await page.evaluate(() =>
      [...document.querySelectorAll('button button, button [role="button"], [role="button"] button, [role="button"] [role="button"], a button, button a')]
        .filter((el) => el.offsetParent !== null)
        .map((el) => el.getAttribute('aria-label') || el.textContent.slice(0, 40)),
    );
    if (nested.length) throw new Error(`${n}: nested interactive elements: ${nested.slice(0, 5).join(' | ')}`);
    await page.screenshot({ path: `${OUT}/${n}.png` });
  };
  const step = (s) => console.log('STEP', s);
  const body = () => page.innerText('body');

  step('onboarding (fresh install): welcome -> name + UPI -> just track my own spending');
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 180000 });
  await page.getByText('Your money, your ledger').waitFor({ timeout: 60000 });
  console.log('isolated:', await page.evaluate(() => crossOriginIsolated));
  await shot('00-onboarding-welcome');
  await page.getByText('Get started', { exact: true }).click();
  await page.getByText('Pick a look').waitFor();
  await shot('00-onboarding-look');
  await page.getByText('Use this look', { exact: true }).click();
  await page.getByLabel('Your name').fill('Nanda');
  await page.getByLabel('UPI ID (optional)').fill('nanda@okaxis');
  await shot('00-onboarding-profile');
  await page.getByText('Continue', { exact: true }).click();
  await page.getByText('Hi Nanda, where to start?').waitFor();
  await shot('00-onboarding-start');
  await page.getByText('Just track my own spending').click();
  await page.getByText('Hisaab', { exact: true }).first().waitFor({ timeout: 60000 });
  await shot('01-home-empty');

  step('profile from onboarding shows in Settings; a reload does not re-run onboarding');
  await page.goto(`${BASE}/settings`);
  await page.getByText('UPI: nanda@okaxis').waitFor();
  await page.locator('text="Nanda" >> visible=true').first().waitFor();
  await page.goto(BASE);
  await page.getByText('Hisaab', { exact: true }).first().waitFor({ timeout: 60000 });
  if ((await body()).includes('Your money, your ledger')) throw new Error('onboarding shown again after completion');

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
  await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
  await page.getByLabel('Amount').fill('9000');
  await page.getByPlaceholder('What was it for?').fill('Villa stay');
  await page.getByText('Multiple people').click();
  await page.getByLabel('Paid by Asha').fill('3000');
  await page.getByLabel('Paid by You').fill('6000');
  await page.getByText('Split equally · ₹3,000.00/person').waitFor();
  await shot('03-add-expense-multipayer');
  await page.getByText('Save', { exact: true }).last().click();

  step('add shares expense: Dinner 1500 paid by Ravi, me 2 shares / Ravi 1, Asha 0');
  await page.getByRole('button', { name: 'Add expense', exact: true }).last().click();
  await page.getByLabel('Amount').fill('1500');
  await page.getByPlaceholder('What was it for?').fill('Swiggy dinner');
  await page.locator('text="Ravi" >> visible=true').first().click();
  await page.locator('text="Shares" >> visible=true').first().click();
  await page.getByLabel('Shares for Asha').fill('0');
  await page.getByLabel('Shares for You').fill('2');
  await page.getByText('Split adds up').waitFor();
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
  await page.getByText('Latest', { exact: true }).waitFor();
  await shot('08-home');
  const home = await body();
  console.log('HOME:', home.slice(0, 500).replace(/\n+/g, ' | '));
  await page.goto(`${BASE}/insights`);
  await page.getByText('By category').waitFor();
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


  // ---------- M1.5 ----------
  const tab = (name) => page.getByRole('tab', { name: new RegExp('^' + name) }).first().click();

  step('group Balances tab: remind + settle on each simplified debt');
  await tab('Balances');
  await page.locator('text="Remind" >> visible=true').first().waitFor();
  const bal = await body();
  if ((bal.match(/₹100\.00/g) ?? []).length < 2) throw new Error('expected two ₹100.00 debts\n' + bal.slice(0, 800));
  await shot('11-group-balances');

  step('group Summary tab: total + A/B/C/D statement');
  await tab('Summary');
  await page.getByText('Total spent').waitFor();
  const sum = await body();
  if (!sum.includes('₹10,800.00')) throw new Error('expected group total ₹10,800.00\n' + sum.slice(0, 800));
  if (!sum.includes('Final balance')) throw new Error('expected final balance statement');
  // Everyone's totals: Villa 9,300 split 3 ways (3,100 each) + dinner 1,500 (You 1,000, Ravi 500).
  await page.getByText('Cost per member').first().waitFor();
  await page.getByLabel('You: total cost ₹4,100.00, paid ₹6,300.00').waitFor();
  await page.getByLabel('Ravi: total cost ₹3,600.00, paid ₹1,500.00').waitFor();
  await shot('12-group-summary');

  step('group Settings tab: delete is blocked while unsettled');
  await tab('Settings');
  await page.getByLabel('Delete group', { exact: true }).click();
  await page.getByLabel('Confirm delete group').click();
  await page.getByText('This group still has open balances', { exact: false }).waitFor();
  await shot('13-group-settings');

  step('group Chat tab: local-only banner, rules once, send, edit, comment on an expense, delete');
  await tab('Chat');
  await page.getByText('Chat reaches your friends once sync is on', { exact: false }).waitFor();
  await page.getByText('No messages yet').waitFor();
  await page.getByTestId('chat-input').fill('Villa deposit is refundable');
  await page.getByTestId('chat-send').click();
  await page.getByTestId('chat-rules').waitFor(); // first message from this phone: rules first
  await page.getByText('Agree and send').click();
  await page.getByText('Villa deposit is refundable').waitFor();
  await page.getByTestId('chat-input').fill('Second message');
  await page.getByTestId('chat-send').click(); // no rules the second time
  await page.getByText('Second message').waitFor();
  await page.getByText('Villa deposit is refundable').click();
  await page.getByTestId('message-edit').click();
  await page.getByText('Editing your message').waitFor();
  await page.getByTestId('chat-input').fill('Villa deposit (₹2,000) is refundable');
  await page.getByTestId('chat-send').click();
  await page.getByText('Villa deposit (₹2,000) is refundable').waitFor();
  await page.getByText(/edited/).first().waitFor();
  await shot('13b-group-chat');

  await tab('Expenses');
  await page.locator('text="Villa stay" >> visible=true').first().click();
  await page.getByTestId('expense-comments').waitFor();
  await page.getByText('Add a comment').click();
  await page.getByTestId('chat-attached-expense').waitFor();
  await page.getByText('Commenting on Villa stay').waitFor();
  await page.getByTestId('chat-input').fill('Includes the cleaning fee');
  await page.getByTestId('chat-send').click();
  await page.getByRole('button', { name: 'on Villa stay' }).waitFor(); // comment shows in the timeline with its expense
  await page.getByText('Second message').click();
  await page.getByTestId('message-delete').click(); // confirm() is auto-accepted
  await page.getByText('Message deleted').waitFor();
  await shot('13c-chat-comment-delete');
  await page.goBack();
  await page.getByText('Comments (1)').waitFor();
  await page.getByText('Includes the cleaning fee').waitFor();
  await shot('13d-expense-comments');

  step('Bills: paste bank SMS (2 txns + OTP) -> drafts -> add one as expense');
  const d = new Date();
  const smsDate = [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map((n) => String(n).padStart(2, '0')).join('/');
  await page.goto(`${BASE}/bills`);
  await page.getByLabel('Paste bank SMS').fill(
    'Sent Rs.250.00\nFrom HDFC Bank A/C *4321\nTo SWIGGY\nOn ' + smsDate + '\nRef 434512345678\n\n' +
    'Your A/C XXXXX123 Credited INR 85,000.00 on ' + smsDate + ' -Deposit by transfer from ACME TECHNOLOGIES PVT LTD. Avl Bal INR 1,23,456.00-SBI\n\n' +
    '482913 is the OTP for trxn of INR 2,499.00 at FLIPKART with your HDFC Bank Card ending 9876. OTP valid for 5 mins. Do not share.');
  await page.getByText('Find transactions').click();
  await page.locator('text=/₹250\\.00/ >> visible=true').first().waitFor();
  await page.locator('text=/₹85,000\\.00/ >> visible=true').first().waitFor();
  await shot('14-bills-inbox');
  // re-pasting the same SMS must not duplicate
  await page.getByLabel('Paste bank SMS').fill('Sent Rs.250.00\nFrom HDFC Bank A/C *4321\nTo SWIGGY\nOn ' + smsDate + '\nRef 434512345678');
  await page.getByText('Find transactions').click();
  await page.waitForTimeout(400);
  const inbox = await body();
  if ((inbox.match(/₹250\.00/g) ?? []).length !== 1) throw new Error('duplicate draft created\n' + inbox.slice(0, 900));
  await page.locator('text="Add expense" >> visible=true').first().click();
  await page.getByLabel('Amount').waitFor();
  const amt = await page.getByLabel('Amount').inputValue();
  if (Number(amt.replace(/,/g, '')) !== 250) throw new Error('draft amount not prefilled: ' + JSON.stringify(amt));
  await shot('15-expense-from-sms');
  await page.getByText('Save', { exact: true }).last().click();
  await page.locator('text=/₹85,000\\.00/ >> visible=true').first().waitFor();
  if ((await body()).match(/₹250\.00/)) throw new Error('added draft should leave the inbox');

  step('Bills: salary credit -> Add as income');
  await page.locator('text="Add as income" >> visible=true').first().click();
  await page.getByLabel('Income amount').waitFor();
  const inc = await page.getByLabel('Income amount').inputValue();
  if (Number(inc.replace(/,/g, '')) !== 85000) throw new Error('income not prefilled: ' + JSON.stringify(inc));
  await shot('16-income');
  await page.getByLabel('Save income').first().click();
  await page.getByText('Inbox is clear').waitFor();

  step('Home reflects income + personal spend');
  await page.goto(BASE);
  await page.getByText('Latest', { exact: true }).waitFor();
  const home2 = await body();
  if (!home2.includes("Income ₹85,000.00, kept ₹80,650.00")) throw new Error('expected December income ₹85,000.00\n' + home2.slice(0, 600));
  await shot('17-home-income');

  step('Search: natural language');
  await page.goto(`${BASE}/search`);
  await page.getByLabel('Search expenses').fill('paid by me');
  await page.locator('text="Villa stay" >> visible=true').first().waitFor();
  const srch = await body();
  if (srch.includes('Swiggy dinner')) throw new Error('"paid by me" must exclude Ravi\'s dinner');
  await shot('18-search');

  step('Global balances');
  await page.goto(`${BASE}/balances`);
  await page.locator('text="Asha" >> visible=true').first().waitFor();
  await shot('19-balances');

  step('Insights money flow');
  await page.goto(`${BASE}/insights`);
  await page.getByText('By category').waitFor();
  await shot('20-insights-spending');
  await tab('Money flow');
  await page.waitForTimeout(400);
  const flow = await body();
  if (!flow.includes('₹85,000.00')) throw new Error('money flow should include income\n' + flow.slice(0, 800));
  await shot('21-insights-flow');

  step('Groups list + categories + settings render');
  await page.goto(BASE);
  await page.getByText('Groups', { exact: true }).last().click();
  await page.locator('text="Goa Trip" >> visible=true').first().waitFor();
  await shot('22-groups');
  await page.goto(`${BASE}/categories`);
  await page.waitForTimeout(600);
  await shot('23-categories');
  await page.goto(`${BASE}/settings`);
  await page.waitForTimeout(600);
  await shot('24-settings');

  // ---------- M3 ----------
  step('Budgets: food budget ₹1,000 vs ₹1,250 spent (dinner share 1,000 + Swiggy 250) -> over');
  await page.goto(`${BASE}/budgets`);
  await page.getByText('Set a budget').click();
  await page.locator('text="Food & Dining" >> visible=true').first().click();
  await page.getByLabel('Monthly budget amount').fill('1000');
  await page.getByText('Add budget', { exact: true }).click();
  await page.getByText('Over by ₹250.00').waitFor();
  await shot('26-budgets');

  step('Foreign currency: $10 personal coffee, rate service offline -> typed rate 83.50');
  // The ECB rate service is unreachable here: prove the offline path (typed rate) works.
  await page.route('**/api.frankfurter.app/**', (r) => r.abort());
  fxBlocked = true;
  await page.goto(`${BASE}/expense/new`);
  await page.getByText('Personal', { exact: true }).last().click();
  await page.getByLabel('Amount').fill('10');
  await page.getByPlaceholder('What was it for?').fill('Coffee in SF');
  await page.getByLabel(/^Currency: .*Change currency$/).click();
  await page.getByLabel('Search currencies').fill('USD');
  await page.getByLabel(/^US dollar, USD/i).first().click();
  const rateField = page.getByLabel(/^Exchange rate: /);
  await rateField.waitFor();
  await rateField.fill('83.5');
  await page.getByText('≈ ₹835.00').waitFor();
  await page.waitForTimeout(500); // let the currency sheet finish sliding away
  await shot('27-expense-usd');
  await page.getByText('Save', { exact: true }).last().click();
  await page.goto(`${BASE}/insights`);
  await page.getByText('By category').waitFor();
  const insUsd = await body();
  // 4,350 before + 835 converted at the saved rate
  if (!insUsd.includes('₹5,185.00')) throw new Error('expected true spending ₹5,185.00 after USD expense\n' + insUsd.slice(0, 700));
  await shot('28-insights-m3');

  step('Insights: custom range (last 30 days) + category-by-month bars');
  await page.getByText('Custom range').first().click();
  await page.getByText('Last 30 days').first().click();
  await page.getByText('By category').waitFor();
  await page.getByText('Categories by month').first().waitFor();
  const rng = await body();
  if (!rng.includes('₹5,185.00')) throw new Error('last-30-days spend should include all December spend\n' + rng.slice(0, 600));
  await shot('29-insights-range');

  step('Statement: preview totals for December');
  await page.goto(`${BASE}/statement`);
  await page.getByText('Export PDF').waitFor();
  const stm = await body();
  if (!stm.includes('₹5,185.00')) throw new Error('statement should show true spending ₹5,185.00\n' + stm.slice(0, 600));
  await shot('30-statement');

  step('Notifications screen explains web limitation');
  await page.goto(`${BASE}/notifications`);
  await page.getByText('Notifications are available in the Android/iOS app').waitFor();
  await shot('31-notifications');

  step('Import: paste CSV (1 duplicate row) -> preview -> import -> re-import adds nothing');
  const csv = [
    'group,date,description,category,amount,currency,paid_by,split',
    'Hill Trek,2026-12-07,Train,Travel,9080,INR,Bo=9080,Bo=2270;Cy=2270;Di=2270;Nanda=2270',
    'Hill Trek,2026-12-13,"Gloves, hats",Shopping,1100,INR,Nanda=1100,Nanda=100;Bo=500;Cy=500',
    'Hill Trek,2026-12-13,"Gloves, hats",Shopping,1100,INR,Nanda=1100,Bo=500;Nanda=100;Cy=500',
  ].join('\n');
  await page.goto(`${BASE}/import`);
  await page.getByLabel('CSV to import').fill(csv);
  await page.getByText('Import 2 expenses').waitFor();
  await page.getByText('1 duplicate skipped', { exact: false }).waitFor();
  await shot('32-import-preview');
  await page.getByText('Import 2 expenses').click();
  await page.getByText('Imported 2 expenses').waitFor();
  await page.goto(`${BASE}/import`);
  await page.getByLabel('CSV to import').fill(csv);
  await page.getByText('Import 0 expenses').waitFor();
  await page.getByText('3 duplicates skipped', { exact: false }).waitFor();
  step('Deposit: an entry paid 100% for someone else -> mark as deposit -> cost drops, balances stay -> change back');
  const dep = 'group,date,description,amount,currency,paid_by,split\nHill Trek,2026-12-25,Cy travel money,5000,INR,Cy=5000,Bo=5000';
  await page.goto(`${BASE}/import`);
  await page.getByLabel('CSV to import').fill(dep);
  await page.getByText('None of them', { exact: true }).click(); // Nanda isn't in this file: that has to be said
  await page.getByText('Import 1 expense', { exact: true }).click();
  await page.getByText('Open Hill Trek').click();
  const openTab = async (name) => page.locator(`role=tab[name=/^${name}/] >> visible=true`).first().click();
  const seen = (label) => page.locator(`[aria-label="${label}"] >> visible=true`).first().waitFor();
  await openTab('Summary');
  await seen('Bo: total cost ₹7,770.00, paid ₹9,080.00');
  await openTab('Expenses');
  await page.locator('text="Cy travel money" >> visible=true').first().click();
  await page.getByText('Was this a deposit?').scrollIntoViewIfNeeded();
  await shot('34-mark-deposit');
  await page.getByText('This was a deposit', { exact: true }).click();
  await page.locator('text="Cy gave Bo a deposit" >> visible=true').first().waitFor();
  await shot('35-deposit-timeline');
  await openTab('Summary');
  await seen('Bo: total cost ₹2,770.00, paid ₹9,080.00, received ₹5,000.00 in deposits · ₹4,080.00 from own pocket');
  await seen('Cy: total cost ₹2,770.00, paid ₹0.00, gave ₹5,000.00 deposit');
  await page.locator('text="Share with the group" >> visible=true').first().scrollIntoViewIfNeeded();
  await shot('36-deposit-summary');
  await openTab('Expenses');
  await page.locator('text="Cy gave Bo a deposit" >> visible=true').first().click();
  await page.locator('text="Change back to an expense" >> visible=true').first().click();
  await page.locator('text="Cy travel money" >> visible=true').first().waitFor();
  await openTab('Summary');
  await seen('Bo: total cost ₹7,770.00, paid ₹9,080.00');

  step('Discount off two bills -> shared in proportion -> costs and total drop');
  await openTab('Expenses');
  await page.getByRole('button', { name: 'Add a discount or refund' }).last().click();
  await page.getByLabel('Amount', { exact: true }).fill('1018');
  await page.getByLabel('Discount on Train, ₹9,080.00').click();
  await page.getByLabel('Discount on Gloves, hats, ₹1,100.00').click();
  // 10% of 10,180: Bo and Cy had 2,770 of it, Di 2,270, me 2,370.
  await page.getByText('Shared the way those bills were', { exact: true }).waitFor();
  if ((await page.getByLabel('Description').inputValue()) !== 'Discount: Gloves, hats, Train') throw new Error('discount name: ' + (await page.getByLabel('Description').inputValue()));
  await shot('37-discount-editor');
  await page.getByText('Shared the way those bills were', { exact: true }).scrollIntoViewIfNeeded();
  await shot('38-discount-split');
  await page.getByText('Save', { exact: true }).last().click();
  await page.locator('[aria-label*="You got back ₹1,018.00"] >> visible=true').first().waitFor();
  await page.locator('[aria-label*="You got back ₹1,018.00"] >> visible=true').first().scrollIntoViewIfNeeded();
  await shot('39-discount-timeline');
  await openTab('Summary');
  await seen('Bo: total cost ₹7,493.00, paid ₹9,080.00');
  await seen('Di: total cost ₹2,043.00, paid ₹0.00');
  await seen('You: total cost ₹2,133.00, paid ₹82.00');
  await openTab('Expenses');
  await page.locator('text="Discount: Gloves, hats, Train" >> visible=true').first().click();
  await page.getByText('Edit discount').first().waitFor();
  if ((await page.locator('[aria-label="Amount"] >> visible=true').first().inputValue()) !== '1018.00') throw new Error('discount should edit as a positive amount');

  await page.goto(`${BASE}/settings`);
  await page.getByText('Share logs').waitFor();
  await shot('33-settings-diagnostics');

  step('Account & sync: local-only build explains itself, app keeps working');
  await page.goto(`${BASE}/settings`);
  await page.getByText('Account & sync').first().click();
  await page.getByText('Sync isn’t set up in this build').waitFor();
  await shot('25-account-local');

  console.log('ERRORS:', errors.filter((e) => !e.includes('DevTools') && !e.includes('LOCAL_NETWORK_ACCESS')).slice(0, 10).join('\n') || 'none');
  console.log('E2E PASSED');
  await browser.close();
})().catch(async (e) => { console.error('E2E FAILED:', e.message.slice(0, 1500)); process.exit(1); });
