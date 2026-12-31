/**
 * How Hisaab works: a practice trip you tap through. Opened from the end of onboarding and any time from
 * Settings → Tutorial. Everything is drawn with the app's real parts in the chosen look; the people and
 * bills are made up and live only on this screen (features/tutorial/lesson.ts).
 */
import { format, subDays } from 'date-fns';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { formatMoney } from '../domain/money';
import { EqualSplit, PayerPicker } from '../features/expense/PeoplePickers';
import { Timeline, type TimelineEntry } from '../features/group/Timeline';
import { ASHA, costs, HOTEL_MINOR, hotelSentence, mine, nameOf, payments, PEOPLE, practiceBills, RAVI, readSample, SAMPLE_SMS, shares, YOU } from '../features/tutorial/lesson';
import { USER_GUIDE_URL } from '../features/tutorial/links';
import { hapticSelection, hapticSuccess } from '../lib/haptics';
import { goBack } from '../lib/nav';
import { Button, Card, Screen, SectionHeader, T } from '../ui/components';
import { Icon, type IconName } from '../ui/Icon';
import { PEOPLE_COLORS } from '../ui/palette';
import { PeopleColorsContext } from '../ui/peopleColors';
import { font, space, useTheme } from '../ui/theme';

const COLORS = new Map(PEOPLE.map((p, i) => [p.id, PEOPLE_COLORS[i]]));
const money = (minor: number) => formatMoney(minor, 'INR').replace(/\.00$/, '');
const STEPS = 7;

export default function Tutorial() {
  const t = useTheme();
  const [step, setStep] = useState(0);
  // The practice trip. Forgotten when the screen closes.
  const [payer, setPayer] = useState(YOU);
  const [sharedBy, setSharedBy] = useState([YOU, ASHA, RAVI]);
  const [settled, setSettled] = useState<string[]>([]);
  const [found, setFound] = useState<'no' | 'draft' | 'added'>('no');
  const bills = practiceBills(payer, sharedBy);
  const last = step === STEPS - 1;

  const change = (f: () => void) => {
    f();
    setSettled([]); // different bills, different payments
  };
  const toggle = (id: string) => change(() => setSharedBy((s) => (s.includes(id) ? (s.length > 1 ? s.filter((x) => x !== id) : s) : PEOPLE.map((p) => p.id).filter((x) => x === id || s.includes(x)))));

  return (
    <PeopleColorsContext value={COLORS}>
      <Screen
        key={step} // each page starts at its top
        edges={[]}
        footer={
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title={step ? 'Back' : 'Close'} variant="secondary" onPress={() => (step ? setStep(step - 1) : goBack())} style={{ flex: 1 }} />
            <Button
              title={last ? 'Done' : 'Next'}
              onPress={() => {
                if (last) return goBack();
                hapticSelection();
                setStep(step + 1);
              }}
              style={{ flex: 2 }}
            />
          </View>
        }
      >
        <View accessible accessibilityLabel={`Page ${step + 1} of ${STEPS}`} style={{ flexDirection: 'row', gap: 5, marginBottom: space.lg }}>
          {Array.from({ length: STEPS }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? t.primary : t.dark ? '#4A464F' : '#D5D2CB' }} />
          ))}
        </View>

        {step === 0 && (
          <Page title="Practise with a trip" intro="You, Asha and Ravi went to the beach. Bills go into a group, and Hisaab works out who owes whom. Your friends don’t need the app for that.">
            <T>This is only practice, so tap anything. Nothing here is saved.</T>
            <SectionHeader title="You paid the hotel" />
            <T variant="hero" fit>
              {money(HOTEL_MINOR)}
            </T>
            <T>Next, say who shares it.</T>
          </Page>
        )}

        {step === 1 && (
          <Page title="Add a bill" intro="A bill needs an amount, who paid, and who shares it. Try it: tap Ravi under “Shared by” to leave Ravi out.">
            <T variant="hero" fit>
              {money(HOTEL_MINOR)}
            </T>
            <T variant="h3">Hotel</T>
            <SectionHeader title="Paid by" />
            <PayerPicker people={PEOPLE} value={payer} onChange={(id) => change(() => setPayer(id))} />
            <SectionHeader title="Shared by" />
            <EqualSplit people={PEOPLE} included={(id) => sharedBy.includes(id)} shareText={(id) => money(shares({ amountMinor: HOTEL_MINOR, sharedBy }).get(id) ?? 0)} onToggle={toggle} />
            <Card style={{ marginTop: space.lg }}>
              <View accessibilityLiveRegion="polite">
                <T variant="h3">{hotelSentence(payer, sharedBy, money)}</T>
              </View>
            </Card>
            <Tip>Not equal? You can also split by exact amounts, percentages or shares, or say that several people paid.</Tip>
          </Page>
        )}

        {step === 2 && (
          <Page title="Every bill in one list" intro="The last column is about you. Plus means you get that back. Minus means it’s your share of a bill someone else paid.">
            <Timeline
              entries={bills.map(
                (b): TimelineEntry => ({
                  id: b.key,
                  date: format(subDays(new Date(), b.daysAgo), 'yyyy-MM-dd'),
                  title: b.title,
                  who: `${nameOf(b.payer)} paid`,
                  amountMinor: b.amountMinor,
                  currency: 'INR',
                  mineMinor: mine(b),
                  mineWords: mine(b) > 0 ? 'you lent' : mine(b) < 0 ? 'you borrowed' : 'not involved',
                  emoji: b.emoji,
                  person: { id: b.payer, name: nameOf(b.payer) },
                  onPress: hapticSelection,
                }),
              )}
            />
            <Tip>In a real group, tap a bill to change it, its date and time included, or to delete it. If the shop gave money back, use the Discount button.</Tip>
          </Page>
        )}

        {step === 3 && (
          <Page title="Settle up" intro="Hisaab adds up all the bills and suggests the fewest payments. Tap Settle when someone has paid.">
            {payments(bills).length === 0 ? <T variant="h3">Nobody owes anything on this trip.</T> : null}
            {payments(bills).map((p) => {
              const key = `${p.from}>${p.to}`;
              const done = settled.includes(key);
              return (
                <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 66, borderBottomWidth: Math.max(1, t.rule), borderBottomColor: t.border }}>
                  <View style={{ flex: 1 }}>
                    <T variant="h3">
                      {nameOf(p.from)} {p.from === YOU ? 'pay' : 'pays'} {p.to === YOU ? 'you' : nameOf(p.to)}
                    </T>
                    <T color={done ? t.settled : p.to === YOU ? t.owed : p.from === YOU ? t.owe : t.text} style={font.money}>
                      {money(p.amountMinor)}
                    </T>
                  </View>
                  {done ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Icon name="check" bold color={t.owed} />
                      <T color={t.owed}>Paid</T>
                    </View>
                  ) : (
                    <Button
                      title="Settle"
                      accessibilityLabel={`Settle ${nameOf(p.from)} to ${nameOf(p.to)}`}
                      onPress={() => {
                        hapticSuccess();
                        setSettled((s) => [...s, key]);
                      }}
                      style={{ paddingVertical: 8 }}
                    />
                  )}
                </View>
              );
            })}
            {payments(bills).length > 0 && settled.length === payments(bills).length ? (
              <T variant="h2" color={t.owed} style={{ marginTop: space.lg }}>
                Everyone is settled up
              </T>
            ) : null}
            <Tip>For real payments, Remind sends a message with the amount, and with a UPI ID it includes a link to pay. Hisaab never moves money itself.</Tip>
          </Page>
        )}

        {step === 4 && (
          <Page title="What it really cost" intro="Paying a bill isn’t the same as what the trip cost you. Your cost is your share of everything, whoever paid.">
            <Figures head={['', 'Cost', 'Paid']} rows={costs(bills).map((c) => [nameOf(c.id), money(c.cost), money(c.paid)])} total={['Total', money(bills.reduce((a, b) => a + b.amountMinor, 0)), money(bills.reduce((a, b) => a + b.amountMinor, 0))]} />
            <T style={{ marginTop: space.md }}>{costSentence(costs(bills))}</T>
            <Tip>You’ll find this in a group under Summary, and at the top what the group spent each month, with your share. Money a friend hands you for bookings is a deposit: it changes who owes whom, but it’s nobody’s cost.</Tip>
          </Page>
        )}

        {step === 5 && (
          <Page title="Share the group" intro="Friends can see the same bills and balances on their own phones.">
            <Numbered
              items={[
                ['Sign in', 'Settings → Account & sync. You get a code by email, no password.'],
                ['Send one link', 'Group → Settings → Share group link. Put it in your group chat. For one friend only, tap Invite next to their name.'],
                ['They join', 'They tap the link, or paste the message under Groups → Join with an invite, and pick their own name.'],
              ]}
            />
            <SectionHeader title="Then you’ll hear about changes" />
            <Card>
              <T variant="h3">Beach trip</T>
              <T>Asha added “Dinner” · ₹1,500. Your share ₹500.</T>
            </Card>
            <Tip>Only one person should create the group. If a friend makes their own copy, you’ll have two. Groups have a chat too.</Tip>
          </Page>
        )}

        {step === 6 && (
          <Page title="Your own money" intro="Hisaab also tracks what you spend alone. Copy a bank SMS and it fills in the bill for you.">
            <Card>
              <T>{SAMPLE_SMS}</T>
              {found === 'no' ? <Button title="Find the payment" onPress={() => setFound('draft')} style={{ marginTop: space.md }} /> : null}
            </Card>
            {found !== 'no' ? (
              <View accessibilityLiveRegion="polite" style={{ marginTop: space.lg, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <T variant="h3">Zomato</T>
                  <T variant="h2">{money(readSample()?.amountMinor ?? 0)}</T>
                </View>
                {found === 'draft' ? (
                  <Button
                    title="Add expense"
                    onPress={() => {
                      hapticSuccess();
                      setFound('added');
                    }}
                    style={{ paddingVertical: 8 }}
                  />
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon name="check" bold color={t.owed} />
                    <T color={t.owed}>Added</T>
                  </View>
                )}
              </View>
            ) : null}
            <SectionHeader title="Where things are" />
            <Place icon="house" name="Home" what="Who owes whom, and this month" />
            <Place icon="users-three" name="Groups" what="Trips, your flat, friends" />
            <Place icon="plus" name="The + button" what="Add a bill from anywhere" />
            <Place icon="chart-bar" name="Insights" what="Where your money goes, and budgets" />
            <Place icon="tray" name="Bills" what="Payments found in SMS, and repeating bills" />
            <T style={{ marginTop: space.md }}>You can run this again from Settings → Tutorial.</T>
            <Button title="Open the full guide" variant="secondary" onPress={() => void Linking.openURL(USER_GUIDE_URL)} style={{ marginTop: space.lg }} />
            <Button title="Create a group" variant="ghost" onPress={() => router.replace('/group/new')} style={{ marginTop: space.sm }} />
          </Page>
        )}
      </Screen>
    </PeopleColorsContext>
  );
}

function costSentence(rows: { id: string; cost: number; paid: number; net: number }[]): string {
  const me = rows.find((r) => r.id === YOU)!;
  const start = `You paid ${money(me.paid)}, but the trip cost you ${money(me.cost)}.`;
  return me.net > 0 ? `${start} You get ${money(me.net)} back.` : me.net < 0 ? `${start} You still owe ${money(-me.net)}.` : `${start} You’re even.`;
}

function Page({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <View>
      <T variant="h1" header>
        {title}
      </T>
      <T style={{ marginTop: space.sm, marginBottom: space.lg }}>{intro}</T>
      {children}
    </View>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <T variant="small" muted style={{ marginTop: space.lg }}>
      {children}
    </T>
  );
}

function Figures({ head, rows, total }: { head: string[]; rows: string[][]; total: string[] }) {
  const t = useTheme();
  const line = (cells: string[], kind: 'head' | 'row' | 'total') => (
    <View
      key={cells[0] || kind}
      accessible
      accessibilityLabel={kind === 'head' ? undefined : `${cells[0]}: cost ${cells[1]}, paid ${cells[2]}`}
      style={{ flexDirection: 'row', alignItems: 'center', minHeight: kind === 'head' ? 30 : 46, borderBottomWidth: kind === 'total' ? 0 : Math.max(1, t.rule), borderBottomColor: t.border }}
    >
      {cells.map((c, i) => (
        <T key={i} variant={kind === 'head' ? 'small' : i === 2 ? 'body' : 'h3'} muted={kind === 'head' || i === 2} style={{ flex: i ? 1 : 1.2, textAlign: i ? 'right' : 'left', ...font.money }}>
          {c}
        </T>
      ))}
    </View>
  );
  return (
    <View>
      {line(head, 'head')}
      {rows.map((r) => line(r, 'row'))}
      {line(total, 'total')}
    </View>
  );
}

function Numbered({ items }: { items: [string, string][] }) {
  const t = useTheme();
  return (
    <View style={{ gap: space.lg }}>
      {items.map(([title, body], i) => (
        <View key={title} style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ width: 34, height: 34, borderRadius: t.form.initial === 'tile' ? t.radius.sm : 17, backgroundColor: t.selBg, alignItems: 'center', justifyContent: 'center' }}>
            <T variant="h3" color={t.selText}>
              {i + 1}
            </T>
          </View>
          <View style={{ flex: 1 }}>
            <T variant="h3">{title}</T>
            <T>{body}</T>
          </View>
        </View>
      ))}
    </View>
  );
}

function Place({ icon, name, what }: { icon: IconName; name: string; what: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${name}: ${what}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 50 }}>
      <Icon name={icon} size={25} color={t.primary} />
      <View style={{ flex: 1 }}>
        <T variant="h3">{name}</T>
        <T variant="small" muted>
          {what}
        </T>
      </View>
    </View>
  );
}
