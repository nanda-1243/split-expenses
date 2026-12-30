/** The Bills inbox, "Find it in Hisaab" and settling up from a message, as screens over a real database. */
import { act, createElement, Fragment, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDraft, listDrafts } from '../src/db/repo/drafts';
import { listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { listSettlements } from '../src/db/repo/settlements';
import type { AppDB } from '../src/db/types';
import { ingestSmsItems } from '../src/features/smscapture/ingest';
import { makeDb } from './helpers';
import { installMiniDom } from './support/miniDom';

type Props = Record<string, any>;
const at = {
  db: null as unknown as AppDB,
  me: '',
  params: {} as Record<string, string>,
  by: new Map<string, Props>(),
  text: [] as string[],
  went: [] as unknown[],
  left: 0,
  asked: [] as string[],
  answer: true,
  sms: { available: true, granted: true },
  phone: [] as { sender: string; body: string; receivedAt: number }[],
  asks: [] as number[],
};
const words = (c: ReactNode): string => (Array.isArray(c) ? c.map(words).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
const box = (p: Props) => createElement(Fragment, null, p.children as ReactNode);
/** What a screen reader says for it: its label, or the words inside. */
const spoken = (c: any): string => (Array.isArray(c) ? c.map(spoken).filter(Boolean).join(', ') : c?.props ? spoken(c.props.children) : words(c));
const pressable = (p: Props) => (at.by.set(p.accessibilityLabel ?? spoken(p.children), p), box(p));

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => at.params,
  useFocusEffect: () => {},
  router: { push: (x: unknown) => at.went.push(x), replace: (x: unknown) => at.went.push(x), navigate: (x: unknown) => at.went.push(x) },
}));
vi.mock('react-native', () => ({
  View: box,
  Pressable: pressable,
  TextInput: (p: Props) => (at.by.set(p.accessibilityLabel, p), null),
  AppState: { addEventListener: () => ({ remove() {} }) },
  Platform: { OS: 'android' },
  Alert: {},
  Linking: {},
  Share: {},
}));
vi.mock('../src/db/client', () => ({ getDb: () => ({ db: at.db, me: at.me }) }));
vi.mock('../src/lib/nav', () => ({ goBack: () => at.left++ }));
vi.mock('../src/lib/haptics', () => ({ hapticSuccess: () => {} }));
vi.mock('../src/ui/peopleColors', () => ({ usePeopleColors: () => () => '#000000' }));
vi.mock('../src/ui/theme', () => ({ space: {}, font: {}, useTheme: () => ({ radius: {}, rule: 1 }) }));
vi.mock('../src/ui/confirm', () => ({
  confirmAction: (title: string, _m: string, _l: string, yes: () => void) => {
    at.asked.push(title);
    if (at.answer) yes();
  },
}));
vi.mock('../src/features/autocapture/AutocaptureBanner', () => ({ AutocaptureBanner: () => null }));
vi.mock('../src/features/currency/FxRateNote', () => ({ chooseFx: () => ({ factor: 1 }), FxRateNote: () => null }));
vi.mock('../src/features/currency/useFxRate', () => ({ useFxRate: () => null }));
vi.mock('../src/features/smscapture/native', async () => {
  const { runBackfill } = await import('../src/features/smscapture/ingest');
  return {
    get smsCaptureAvailable() {
      return at.sms.available;
    },
    hasSmsPermission: () => at.sms.granted,
    importRecentSms: (db: AppDB, days: number, onProgress: (n: number) => void) => {
      at.asks.push(days);
      return runBackfill(db, { readInbox: async (since: number, n: number) => at.phone.filter((m) => m.receivedAt >= since).slice(0, n) }, { days, now: NOW, onProgress });
    },
  };
});
vi.mock('../src/ui/components', () => ({
  Screen: box,
  Card: box,
  Avatar: () => null,
  Labelled: () => null,
  IconButton: () => null,
  SectionHeader: (p: Props) => (at.text.push(p.title), null),
  Field: (p: Props) => (at.by.set(p.accessibilityLabel, p), null),
  Button: (p: Props) => (at.by.set(p.title, p), at.by.set(p.accessibilityLabel ?? p.title, p), null),
  Chip: (p: Props) => (at.by.set(p.label, p), null),
  Row: (p: Props) => (at.by.set(p.accessibilityLabel, p), at.text.push(p.title, p.subtitle ?? ''), null),
  Empty: (p: Props) => (at.text.push(p.title), box({ children: p.action })),
  T: (p: Props) => (at.text.push(words(p.children)), null),
}));

const NOW = new Date(2026, 11, 31, 12).getTime();
const { Inbox, NoticeBar } = await import('../src/features/bills/Inbox');
const { say } = await import('../src/features/bills/notice');
const { default: MatchMessage } = await import('../src/app/match');
const { default: Settle } = await import('../src/app/settle');

let root: { render(e: unknown): void; unmount(): void } | null = null;
/** Draw again from scratch, as the props of what is on the screen now. */
const look = () => {
  Object.assign(at, { by: new Map(), text: [] });
  act(() => root!.render(createElement(Fragment, { key: Math.random() }, current)));
};
let current: ReactNode;
const show = (el: ReactNode) => {
  act(() => root?.unmount());
  current = el;
  root = createRoot(installMiniDom());
  look();
};
const inbox = () => show([createElement(Inbox, { key: 'i' }), createElement(NoticeBar, { key: 'n' })]);
/** Press without losing the screen's state: only what is drawn after it is collected. */
const press = async (label: string) => {
  const p = at.by.get(label);
  if (!p) throw new Error(`No “${label}” among: ${[...at.by.keys()].join(' | ')}`);
  Object.assign(at, { by: new Map(at.by), text: [] });
  await act(async () => {
    await p.onPress();
    await new Promise((r) => setTimeout(r, 20));
  });
};
const has = (label: string) => at.by.has(label);

let goa: string;
let ravi: string;
let ref = 0;
const msg = (rupees: string, day: string, who = 'shop@ybl', verb = 'debited from A/c XX1234 to') => {
  const [y, m, d] = day.split('-').map(Number);
  return { sender: 'AX-HDFCBK', body: `Rs.${rupees} ${verb} ${who} on ${day.split('-').reverse().join('-')}. UPI Ref ${434500000000 + ref++}`, receivedAt: new Date(y, m - 1, d, 21, 15).getTime() };
};
const waiting = (...m: ReturnType<typeof msg>[]) => ingestSmsItems(at.db, m).ids;
const bill = (description: string, amountMinor: number, spentOn: string, payer = at.me) => {
  const r = saveExpense(at.db, { groupId: goa, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn, payers: [{ personId: payer, amountMinor }], splitType: 'equal', splitInputs: [{ personId: at.me }, { personId: ravi }] });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  Object.assign(at, { ...makeDb(), params: {}, went: [], left: 0, asked: [], answer: true, sms: { available: true, granted: true }, phone: [], asks: [] });
  goa = createGroup(at.db, { name: 'Goa trip', type: 'trip', newMembers: [{ displayName: 'Ravi' }] });
  ravi = listGroupMembers(at.db, goa).find((m) => m.displayName === 'Ravi')!.id;
  say(null);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
});

describe('getting older messages from the Bills page', () => {
  it('reads as far back as they choose, and offers the next step further after that', async () => {
    at.phone = [msg('700.00', '2026-02-10'), msg('800.00', '2026-08-10'), msg('900.00', '2026-12-10')];
    inbox();
    expect(at.by.get('90 days')!.active).toBe(true);
    await press('Find older payments');
    expect(listDrafts(at.db).map((d) => d.occurredOn)).toEqual(['2026-12-10']);
    expect(at.text.join(' ')).toContain('Found 1 payment in the last 90 days. It’s new in your inbox.');
    inbox(); // a later visit: it has the last 90 days, so 6 months is next
    await press('Older bank messages, Show'); // folded away, because messages are waiting
    expect(at.by.get('6 months')!.active).toBe(true);
    await press('1 year');
    await press('Find older payments');
    expect(at.asks).toEqual([90, 365]);
    expect(listDrafts(at.db).map((d) => d.occurredOn)).toEqual(['2026-12-10', '2026-08-10', '2026-02-10']);
    expect(at.text.join(' ')).toContain('Found 3 payments in the last year. 2 are new in your inbox, and 1 was already here.');
  });

  it('without SMS access it leads to the page with the disclosure, and asks Android nothing here', async () => {
    at.sms.granted = false;
    inbox();
    expect(has('Find older payments')).toBe(false);
    await press('Get older messages');
    expect(at.went).toEqual(['/sms-capture']);
    expect(at.asks).toEqual([]);
  });

  it('the GitHub version cannot read messages: it says so, and paste stays', () => {
    at.sms = { available: false, granted: false };
    inbox();
    expect([...at.by.keys()].some((k) => k.startsWith('Older bank messages'))).toBe(false);
    expect(has('Find transactions')).toBe(true);
    expect(at.text.join(' ')).toContain('Only the Google Play version of Hisaab can read them by itself.');
  });
});

describe('a message that looks like something already there', () => {
  it('shows which one and how it differs; linking takes it off, and Undo puts it back', async () => {
    const [d] = waiting(msg('498.50', '2026-12-12'));
    const e = bill('Dinner', 50000, '2026-12-13');
    inbox();
    expect(at.text).toEqual(expect.arrayContaining(['Is it this one, already in Hisaab?', 'Dinner', '₹500.00', 'Goa trip · 13 Dec', '₹1.50 more, 1 day later']));
    expect(getDraft(at.db, d)!.status).toBe('pending'); // never by itself
    await press('Yes, link it');
    expect(getDraft(at.db, d)).toMatchObject({ status: 'added', resultId: e });
    expect(at.text).toContain('Linked to Dinner');
    expect(listExpenses(at.db, at.me, { groupId: goa })).toHaveLength(1);
    await press('Undo');
    expect(getDraft(at.db, d)!.status).toBe('pending');
  });

  it('"It’s new" leaves the message, with the buttons to add it', async () => {
    waiting(msg('498.50', '2026-12-12'));
    bill('Dinner', 50000, '2026-12-13');
    inbox();
    expect(has('Add expense')).toBe(false);
    await press('It’s new');
    expect(at.text).not.toContain('Dinner');
    expect(has('Add expense')).toBe(true);
    expect(listDrafts(at.db)).toHaveLength(1);
  });

  it('"Pick another" lists the rest; picking one links it and the Undo waits in the inbox', async () => {
    const [d] = waiting(msg('498.50', '2026-12-12'));
    bill('Dinner', 50000, '2026-12-13');
    const taxi = bill('Taxi', 90000, '2026-12-01');
    inbox();
    await press('Pick another');
    expect(at.went).toEqual([{ pathname: '/match', params: { draftId: d } }]);
    at.params = { draftId: d };
    show(createElement(MatchMessage));
    expect(at.text.filter((x) => ['Dinner', 'Taxi'].includes(x))).toEqual(['Dinner', 'Taxi']);
    await press('Link to Taxi, ₹900.00, 1 Dec');
    expect(getDraft(at.db, d)).toMatchObject({ status: 'added', resultId: taxi });
    expect(at.left).toBe(1);
    inbox();
    expect(at.text).toContain('Linked to Taxi');
    expect(has('Undo')).toBe(true);
  });

  it('opened again after it was dealt with, the list says so instead of linking twice', () => {
    at.params = { draftId: 'gone' };
    show(createElement(MatchMessage));
    expect(at.text).toContain('This message is dealt with');
  });

  it('links all the exact ones together after a question, and leaves the similar one', async () => {
    waiting(msg('1,111.00', '2026-12-12'), msg('2,222.00', '2026-12-13'), msg('498.50', '2026-12-12'), msg('75.00', '2026-12-20'));
    bill('A', 111100, '2026-12-12');
    bill('B', 222200, '2026-12-13');
    bill('C', 50000, '2026-12-12');
    inbox();
    expect([has('All 4'), has('Already here? 3'), has('New 1')]).toEqual([true, true, true]);
    at.answer = false;
    await press('Link all 2');
    expect(listDrafts(at.db)).toHaveLength(4);
    at.answer = true;
    await press('Link all 2');
    expect(at.asked).toEqual(['Link 2 messages?', 'Link 2 messages?']);
    expect(listDrafts(at.db).map((d) => d.amountMinor)).toEqual([7500, 49850]);
    await press('Undo');
    expect(listDrafts(at.db)).toHaveLength(4);
  });
});

describe('an inbox with hundreds of messages', () => {
  const day = (i: number) => new Date(Date.UTC(2026, 11, 28 - i * 2)).toISOString().slice(0, 10);
  it('is folded into months, drawn a page at a time, and a month goes in one go', async () => {
    waiting(...Array.from({ length: 150 }, (_, i) => msg(`${1000 + i * 7}.00`, day(i))).reverse(), ...Array.from({ length: 30 }, (_, i) => msg(`${3000 + i * 7}.00`, '2026-12-05')));
    inbox();
    const cards = () => [...at.by.keys()].filter((k) => k.startsWith('Add expense ')).length;
    const december = listDrafts(at.db).filter((d) => d.occurredOn.startsWith('2026-12')).length;
    expect(december).toBeGreaterThan(40);
    expect(at.text).toContain(`December · ${december}`);
    expect(at.text).toContain('March · 14');
    expect(at.text).not.toContain('Dismiss all 14');
    expect(listDrafts(at.db)).toHaveLength(180);
    expect(cards()).toBeLessThanOrEqual(20);
    expect(has('Show 20 more')).toBe(true);
    await press(`Dismiss all ${december} from December`);
    expect(at.asked).toEqual([`Dismiss ${december} messages from December?`]);
    expect(listDrafts(at.db)).toHaveLength(180 - december);
    expect(at.text).toContain(`Dismissed ${december} messages`);
    await press('Undo');
    expect(listDrafts(at.db)).toHaveLength(180);
  });

  it('a short one stays a plain list', () => {
    waiting(msg('100.00', '2026-12-12'), msg('200.00', '2026-10-12'));
    inbox();
    expect(at.text.some((x) => x.startsWith('December ·'))).toBe(false);
    expect(has('Dismiss all 1 from December')).toBe(false);
  });
});

describe('a payment to a friend', () => {
  it('is offered as settling up, and recorded with the day and time of the message', async () => {
    bill('Hotel', 300000, '2026-10-01', ravi); // I owe Ravi 1,500
    const [d] = waiting(msg('1,000.00', '2026-10-20', 'ravi.kumar@okicici'));
    inbox();
    expect(at.text).toContain('You owe Ravi ₹1,500.00 in Goa trip.');
    await press('Settle up with Ravi');
    const [to] = at.went as { pathname: string; params: Record<string, string> }[];
    expect(to).toEqual({ pathname: '/settle', params: { groupId: goa, from: at.me, to: ravi, amount: '150000', currency: 'INR', draftId: d } });
    at.params = to.params;
    show(createElement(Settle));
    expect(at.by.get('Settlement amount')!.value).toBe('1000.00');
    expect(has('Record cash payment')).toBe(false);
    expect(at.text).toContain('20 Oct, 9:15 pm, from your bank message. No money moves now.');
    await press('Record this payment');
    expect(listSettlements(at.db, goa)).toMatchObject([{ fromPersonId: at.me, toPersonId: ravi, amountMinor: 100000, settledOn: '2026-10-20', settledTime: '21:15', method: 'upi' }]);
    expect(getDraft(at.db, d)!.status).toBe('added');
    expect(at.left).toBe(1);
  });

  it('can be said on the list too, for a friend with nothing open', async () => {
    const [d] = waiting(msg('1,000.00', '2026-10-20'));
    at.params = { draftId: d };
    show(createElement(MatchMessage));
    expect(has('Settle up with Ravi')).toBe(false);
    await press('Pick a friend');
    await press('Settle up with Ravi');
    expect(at.went).toEqual([{ pathname: '/settle', params: { groupId: goa, from: at.me, to: ravi, amount: '0', currency: 'INR', draftId: d } }]);
  });
});
