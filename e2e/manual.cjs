// Takes the pictures of the user manual from the running app.   OUT=dir node e2e/manual.cjs   (setup: trip-phone.cjs)
const { mkdirSync, writeFileSync } = require('fs');
const { start, trip } = require('./trip-phone.cjs');
const OUT = process.env.OUT ?? 'docs/manual/raw';
mkdirSync(OUT, { recursive: true });

(async () => {
  const s = await start();
  const facts = {};
  const phones = [];
  try {
    const a = await s.phone();
    phones.push(a);
    const shot = async (name, p = a) => { await p.page.waitForTimeout(400); await p.page.screenshot({ path: `${OUT}/${name}.png` }); console.log(name); };
    await a.tap('Get started');
    await shot('01-look');
    await a.tap('Use this look');
    await a.page.getByLabel('Your name').fill(trip.ME);
    await a.page.getByLabel('UPI ID (optional)').fill('you@okbank');
    await shot('02-name');
    await a.tap('Continue');
    await a.tap('Create a group');
    await a.page.getByPlaceholder('Goa trip, Flat 302, …').fill(trip.GROUP);
    await a.page.getByPlaceholder('Person 1 name').fill(trip.FRIEND);
    await shot('04-new-group');
    await s.load(a);
    await a.go('/');
    await a.see('Latest');
    await shot('03-home');
    await a.go(a.group);
    await a.see('"Expenses & payments"');
    await shot('05-bills');
    await a.tab('Balances');
    await shot('10-balances');
    await a.tab('Summary');
    await a.see('"Cost per member"');
    facts.summary = await a.page.innerText('body');
    await shot('12-summary');
    await a.scrollTo('Cost per member', 70);
    await shot('13-cost');

    await a.go(`/expense/new?groupId=${a.group.split('/group/')[1]}`);
    await a.page.getByLabel('Amount').fill('890');
    await a.page.getByPlaceholder('What was it for?').fill('Dinner');
    await shot('06-add');
    await a.scrollTo('Paid by', 90);
    await shot('07-split');
    await a.tap('Shares');
    await a.page.waitForTimeout(200);
    await shot('08-shares');
    await a.go(`/expense/new?groupId=${a.group.split('/group/')[1]}&discount=1`);
    await a.page.getByLabel('Amount').fill('700');
    await a.scrollTo('Discount or refund', 90);
    await shot('09-discount');
    await a.go(a.group);
    await a.page.locator('role=button[name=/^Settle/] >> visible=true').first().click();
    await a.see('Record cash payment');
    await shot('11-settle');

    // sharing: sign in, invite, the friend joins on another phone
    await a.go('/account');
    await a.see('Email me a code');
    await shot('14-sign-in');
    await s.signIn(a, 'you@example.com');
    await a.see('Synced just now');
    await a.go(a.group);
    await a.tab('Settings');
    await a.page.getByLabel(`Invite ${trip.FRIEND} to join`).scrollIntoViewIfNeeded();
    await shot('15-invite');
    await a.page.getByLabel(`Invite ${trip.FRIEND} to join`).click();
    await a.page.waitForFunction(() => window.__shared.length > 0);
    const invite = await a.page.evaluate(() => window.__shared[0]);
    const b = await s.phone();
    phones.push(b);
    await s.onboard(b, trip.FRIEND);
    await b.tap('Join with an invite');
    await b.page.getByLabel('Invite message or link').fill(invite);
    await shot('16-join', b);
    await b.tap('Continue');
    await b.tap('Sign in to join');
    await s.signIn(b, 'friend@example.com');
    await b.button(`I’m ${trip.FRIEND}, join`);
    await b.see('"Expenses & payments"');
    await shot('17-joined', b);
    await b.tab('Chat');
    const say = async (p, text) => {
      await p.page.getByTestId('chat-input').fill(text);
      await p.page.getByTestId('chat-send').click();
      await p.page.waitForTimeout(300);
      if (await p.page.getByTestId('chat-rules').isVisible()) await p.tap('Agree and send'); // once per phone
      await p.see(`"${text}"`);
    };
    await say(b, 'Did you add the cab to New Delhi station?');
    await b.page.waitForTimeout(3500);
    await a.go(`${a.group}?tab=chat`);
    await a.see('"Did you add the cab to New Delhi station?"');
    await say(a, 'Yes, it’s under 26 December');
    await shot('18-chat');

    // your own money
    await a.go('/bills');
    await a.page.getByPlaceholder('Rs.250', { exact: false }).fill('Rs.250.00 debited from A/c XX1234 to swiggy@icici on 26-12-26. UPI Ref 434512345678');
    await a.tap('Find transactions');
    await a.page.waitForTimeout(500);
    await a.scrollTo('To review · 1', 80).catch(() => undefined);
    await shot('19-inbox');
    await a.go('/insights');
    await a.see('"By category"');
    await shot('20-insights');
    await a.scrollTo('By category', 40);
    await shot('21-categories');
    await a.go('/search');
    await a.page.locator('input').first().fill(`paid by ${trip.FRIEND.split(' ')[0]}`);
    await shot('22-search');
    await a.go('/budgets');
    await shot('23-budgets');
    await a.go('/settings');
    await shot('24-settings');
    await a.go('/notifications');
    await a.see('"Group changes"');
    await a.scrollTo('Reminders', 70);
    await shot('25-notifications');
    await a.go('/import');
    await shot('27-import');
    await a.go('/tutorial');
    await a.see('Practise with a trip');
    await a.tap('Next');
    await shot('30-tutorial');
    for (const [name, file] of [['Station board', '28-station'], ['Faces', '29-faces'], ['Silent', '30-silent'], ['Minimal', '31-minimal'], ['Professional', '32-professional'], ['Classic', '33-classic']]) {
      await s.look(a, name);
      await a.go('/');
      await a.see('Latest');
      await shot(`${file}-home`);
      await a.go(a.group);
      await a.see('"Expenses & payments"');
      await shot(`${file}-bills`);
    }
    writeFileSync(`${OUT}/summary.txt`, facts.summary);
    console.log('MANUAL PICTURES DONE');
  } catch (e) {
    for (const p of phones) console.log('---', p.page.url(), '\n', (await p.page.innerText('body').catch(() => '')).slice(-500));
    console.error('MANUAL FAILED:', e.message.slice(0, 900));
    process.exitCode = 1;
  } finally {
    await s.close();
  }
})();
