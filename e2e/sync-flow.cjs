// Two phones, one shared group, through the real UI and a real Postgres (migrations + RLS):
//   sign in -> upload -> invite -> friend pastes the invite -> both see the same balances -> group link -> delete account.
// Usage:
//   bash scripts/pg-sync-db.sh
//   EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 EXPO_PUBLIC_SUPABASE_ANON_KEY=test npx expo start --web --port 8083
//   node e2e/sync-flow.cjs          (BASE=http://localhost:8083)
const { chromium } = require('playwright');
const { startFakeSupabase, CODE } = require('./fake-supabase.cjs');
const OUT = process.env.OUT ?? 'e2e/screenshots';
require('fs').mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE ?? 'http://localhost:8083';
const step = (s) => console.log('STEP', s);
const seen = (page, text, opts = {}) => page.locator(`text=${text} >> visible=true`).first().waitFor({ timeout: 12000, ...opts });
const tap = (page, text) => page.locator(`text="${text}" >> visible=true`).first().click();

(async () => {
  const server = await startFakeSupabase({ port: 54399, database: process.env.HISAAB_SYNC_DB || 'hisaab_sync_test' });
  // The page is served through a test proxy, so Chromium would otherwise refuse calls to the local stand-in.
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] });
  const errors = [];
  const pages = [];
  let phoneNo = 0;
  async function phone() {
    const n = ++phoneNo;
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route(`${BASE}/**`, async (route) => {
      // Fonts and pictures need no extra headers, and the dev server drops connections when all are proxied.
      if (['font', 'image'].includes(route.request().resourceType())) return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-opener-policy': 'same-origin' } });
    });
    await ctx.addInitScript(() => {
      window.__shared = [];
      navigator.share = async (d) => { window.__shared.push(d.text ?? d.url ?? ''); };
    });
    ctx.setDefaultTimeout(12000);
    const page = await ctx.newPage();
    pages.push(page);
    page.on('pageerror', (e) => errors.push(`phone ${n} pageerror: ${e.message}`));
    page.on('console', (m) => {
      // The stand-in has no Realtime socket; the app polls instead.
      if (m.type() === 'error' && !/WebSocket|realtime/i.test(m.text())) errors.push(`phone ${n}: ${m.text()}`);
    });
    page.on('dialog', (d) => d.accept());
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 240000 });
    await seen(page, 'Your money, your ledger', { timeout: 90000 });
    await tap(page, 'Get started');
    await tap(page, 'Use this look');
    return page;
  }
  async function signIn(page, email) {
    await page.getByLabel('Email address').fill(email);
    await tap(page, 'Email me a code');
    await page.getByLabel('Code from the email').fill(CODE);
    await tap(page, 'Verify');
  }

  try {
  step('phone 1: onboarding, a group with Ravi, a bill, sign in, everything uploads');
  const a = await phone();
  await a.getByLabel('Your name').fill('Asha');
  await tap(a, 'Continue');
  await seen(a, 'Join with an invite');
  await a.getByText('Create a group', { exact: true }).click();
  await a.getByPlaceholder('Goa trip, Flat 302, …').fill('Goa Trip');
  await a.getByPlaceholder('Person 1 name').fill('Ravi');
  await tap(a, 'Create group');
  await seen(a, 'Everyone is settled up');
  await a.locator('role=button[name="Add expense"] >> visible=true').last().click();
  await a.getByLabel('Amount').fill('9000');
  await a.getByPlaceholder('What was it for?').fill('Villa stay');
  await a.locator('text="Save" >> visible=true').last().click();
  await seen(a, '"Ravi → You"');
  const groupUrl = a.url();
  await a.goto(`${BASE}/account`);
  await signIn(a, 'asha@example.com');
  await seen(a, 'Signed in as');
  await seen(a, 'Synced just now');
  await a.screenshot({ path: `${OUT}/s1-signed-in.png` });

  step('phone 1: invite Ravi');
  await a.goto(groupUrl);
  await a.locator('role=tab[name=/^Settings/] >> visible=true').first().click();
  await a.getByLabel('Invite Ravi to join').click();
  await a.waitForFunction(() => window.__shared.length > 0, null, { timeout: 30000 });
  const invite = await a.evaluate(() => window.__shared[0]);
  if (!/only for Ravi.+hisaab:\/\/join\?t=.+Join with an invite/s.test(invite)) throw new Error('bad invite text: ' + invite);

  step('phone 2: a new user already has their own data, then pastes the whole message to join');
  const b = await phone();
  await b.getByLabel('Your name').fill('Ravi K');
  await tap(b, 'Continue');
  await tap(b, 'Join with an invite');
  await b.getByLabel('Invite message or link').fill('hello there');
  await tap(b, 'Continue');
  await seen(b, 'no invite in that text');
  await b.getByLabel('Invite message or link').fill(invite);
  await b.screenshot({ path: `${OUT}/s2-paste-invite.png` });
  await tap(b, 'Continue');
  await tap(b, 'Sign in to join');
  await signIn(b, 'ravi@example.com');
  await seen(b, 'This invite is for Ravi');
  await seen(b, 'Your name here is Ravi K');
  await b.screenshot({ path: `${OUT}/s2a-whose-invite.png` });
  await b.locator('role=button[name="I’m Ravi, join"] >> visible=true').first().click();

  step('phone 2: Ravi K was added as "Ravi", so the app asks which name to use; the choice reaches phone 1');
  await seen(b, 'Which name should friends see?');
  await b.screenshot({ path: `${OUT}/s2b-name-choice.png` });
  await b.getByRole('radio', { name: 'Ravi K, Your name now' }).click();
  await b.locator('role=button[name="Open the group"] >> visible=true').first().click();

  step('phone 2: right after joining, WITHOUT a restart, balances are from Ravi’s side');
  await seen(b, '"You → Asha"');
  await seen(b, '₹4,500.00');
  await b.screenshot({ path: `${OUT}/s3-joined.png` });

  step('phone 2 adds a bill; phone 1 gets it');
  await b.locator('role=button[name="Add expense"] >> visible=true').last().click();
  await b.getByLabel('Amount').fill('1000');
  await b.getByPlaceholder('What was it for?').fill('Scooter');
  await b.locator('text="Save" >> visible=true').last().click();
  await seen(b, '₹4,000.00');
  await b.waitForTimeout(4000); // 2 s debounce + push
  await a.goto(`${BASE}/account`);
  await seen(a, 'Synced just now');
  await a.goto(groupUrl);
  await seen(a, 'Scooter');
  await seen(a, '₹4,000.00');
  await seen(a, '"Ravi K → You"');

  step('phone 1 adds Zoya and shares the group link; phone 2 is told it has already joined; phone 3 picks Zoya');
  await a.locator('role=tab[name=/^Settings/] >> visible=true').first().click();
  await a.getByLabel('New member name').fill('Zoya');
  await tap(a, 'Add');
  await a.waitForTimeout(4000); // 2 s debounce + push
  await a.evaluate(() => { window.__shared = []; });
  await tap(a, 'Share group link');
  await a.waitForFunction(() => window.__shared.length > 0, null, { timeout: 30000 });
  const groupLink = await a.evaluate(() => window.__shared[0]);
  await seen(a, 'A group link is on until');
  await a.screenshot({ path: `${OUT}/s3a-group-link.png` });
  const c = await phone();
  await c.getByLabel('Your name').fill('Zoya');
  await tap(c, 'Continue');
  await tap(c, 'Join with an invite');
  await c.getByLabel('Invite message or link').fill(groupLink);
  await tap(c, 'Continue');
  await tap(c, 'Sign in to join');
  await signIn(c, 'zoya@example.com');
  await seen(c, 'Which one is you?');
  await c.getByRole('radio', { name: 'Zoya' }).click();
  await c.screenshot({ path: `${OUT}/s3b-pick-your-name.png` });
  await tap(c, 'Join as Zoya');
  await seen(c, 'Villa stay');
  await b.goto(`${BASE}/join`);
  await b.getByLabel('Invite message or link').fill(groupLink);
  await tap(b, 'Continue');
  await seen(b, 'You’re already in this group');
  await tap(b, 'Open the group');
  await seen(b, '₹4,000.00');
  await tap(a, 'Switch off the group link');
  await seen(a, 'One link for everyone', { state: 'detached' });

  step('phone 1 deletes the account: phone keeps its copy, the server forgets, Ravi keeps the bills');
  await a.goto(`${BASE}/account`);
  await tap(a, 'Delete account…');
  await a.getByLabel('Type DELETE to confirm').fill('DELETE');
  await a.screenshot({ path: `${OUT}/s4-delete-account.png` });
  await tap(a, 'Delete account');
  await seen(a, 'Sign in with email');
  await a.goto(groupUrl);
  await seen(a, 'Villa stay');
  await seen(a, '"Ravi K → You"');
  const left = await server.pool.query('select count(*)::int as n from auth.users');
  if (server.users.has('asha@example.com')) throw new Error('account still there');
  console.log('accounts left on the server:', left.rows[0].n);
  await b.goto(`${BASE}/account`);
  await seen(b, 'Synced just now');
  await tap(b, 'Sync now');
  await b.waitForTimeout(1500);
  await b.goto(groupUrl);
  await seen(b, 'Villa stay');
  await seen(b, '"You → Asha"');
  await seen(b, '₹4,000.00');

  } catch (e) {
    for (const [i, p] of pages.entries()) {
      await p.screenshot({ path: `${OUT}/failed-phone${i + 1}.png` }).catch(() => undefined);
      console.log(`--- phone ${i + 1} at ${p.url()}\n${(await p.innerText('body').catch(() => '')).slice(-700)}`);
    }
    console.log(errors.slice(0, 8).join('\n'));
    throw e;
  }

  if (errors.length) throw new Error('console errors:\n' + errors.slice(0, 8).join('\n'));
  console.log('SYNC E2E PASSED');
  await browser.close();
  await server.close();
})().catch(async (e) => { console.error('SYNC E2E FAILED:', e.message.slice(0, 1800)); process.exit(1); });
