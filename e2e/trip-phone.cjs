// Shared by manual.cjs and demo.cjs: "phones" (browser contexts) with a real trip loaded, against the
// Supabase stand-in. Needs:  bash scripts/pg-sync-db.sh
//   EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 EXPO_PUBLIC_SUPABASE_ANON_KEY=test npx expo start --web --port 8083
// CSV=file (default e2e/fixtures/trip.csv), ME=its name for you, FRIEND=who joins from an invite.
const { chromium } = require('playwright');
const { readFileSync } = require('fs');
const { join } = require('path');
const { startFakeSupabase, CODE } = require('./fake-supabase.cjs');

const BASE = process.env.BASE ?? 'http://localhost:8083';
const ME = process.env.ME ?? 'Nanda';
const FRIEND = process.env.FRIEND ?? 'Arjun';
const CSV = readFileSync(process.env.CSV ?? join(__dirname, 'fixtures/trip.csv'), 'utf8');
const GROUP = CSV.split('\n')[1].split(',')[0];

exports.trip = { BASE, ME, FRIEND, CSV, GROUP };
exports.start = async () => {
  const server = await startFakeSupabase({ port: 54399, database: process.env.HISAAB_SYNC_DB || 'hisaab_sync_test' });
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] });
  const phone = async (scale = 2) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale });
    ctx.setDefaultTimeout(15000);
    await ctx.route(`${BASE}/**`, async (route) => {
      if (['font', 'image'].includes(route.request().resourceType())) return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-opener-policy': 'same-origin' } });
    });
    await ctx.addInitScript(() => {
      window.__shared = [];
      navigator.share = async (d) => void window.__shared.push(d.text ?? '');
      // No focus outline or blinking cursor in pictures.
      const css = () => { const s = document.createElement('style'); s.textContent = 'input,textarea{outline:none!important;caret-color:transparent}*{scrollbar-width:none}::-webkit-scrollbar{display:none}'; document.head?.appendChild(s); };
      document.readyState === 'loading' ? addEventListener('DOMContentLoaded', css) : css();
    });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.accept());
    const p = {
      page,
      see: (text) => page.locator(`text=${text} >> visible=true`).first().waitFor(),
      tap: (text) => page.locator(`text="${text}" >> visible=true`).first().click(),
      button: (name) => page.locator(`role=button[name="${name}"] >> visible=true`).last().click(),
      tab: (name) => page.locator(`role=tab[name=/^${name}/] >> visible=true`).first().click(),
      go: (path) => page.goto(BASE + path),
      /** The scrolling part of the page on top. */
      scroll: (y) => page.evaluate((to) => { const s = [...document.querySelectorAll('div')].filter((e) => e.offsetParent && e.scrollHeight > e.clientHeight + 30 && /auto|scroll/.test(getComputedStyle(e).overflowY)).at(-1); if (s) s.scrollTop = to; return s?.scrollTop ?? 0; }, y),
      /** Scroll so that `text` sits `top` px from the top; returns the position. */
      scrollTo: async (text, top = 90) => {
        const box = await page.locator(`text="${text}" >> visible=true`).first().boundingBox();
        const now = await page.evaluate(() => [...document.querySelectorAll('div')].filter((e) => e.offsetParent && e.scrollHeight > e.clientHeight + 30 && /auto|scroll/.test(getComputedStyle(e).overflowY)).at(-1)?.scrollTop ?? 0);
        return p.scroll(Math.max(0, now + box.y - top));
      },
    };
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 240000 });
    await p.see('Get started');
    return p;
  };
  const onboard = async (p, name) => {
    await p.tap('Get started');
    await p.tap('Use this look');
    await p.page.getByLabel('Your name').fill(name);
    await p.tap('Continue');
  };
  const load = async (p) => {
    await p.go('/import');
    await p.page.getByLabel('CSV to import').fill(CSV);
    await p.page.locator('text=/^Import \\d+/ >> visible=true').first().click();
    await p.page.getByText('Imported', { exact: false }).first().waitFor();
    await p.go('/groups');
    await p.tap(GROUP);
    await p.page.getByLabel('Go back').first().waitFor();
    p.group = p.page.url().replace(BASE, '').split('?')[0];
  };
  const signIn = async (p, email) => {
    await p.page.getByLabel('Email address').fill(email);
    await p.tap('Email me a code');
    await p.page.getByLabel('Code from the email').fill(CODE);
    await p.tap('Verify');
  };
  const look = async (p, name) => {
    await p.go('/look');
    await p.page.getByRole('radio', { name }).click();
  };
  return { phone, onboard, load, signIn, look, close: async () => { await browser.close(); await server.close(); } };
};
