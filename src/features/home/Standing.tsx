/**
 * The top of Home: where you stand and with whom. Same facts in the three looks, each in its own form:
 * a labelled account book with "to get / to give" columns, a station board, or a row of faces.
 */
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { balancePhrase, Avatar, IconButton, T } from '../../ui/components';
import { Stitches } from '../../ui/Cloth';
import { usePeopleColors } from '../../ui/peopleColors';
import { font, space, useTheme } from '../../ui/theme';
import { formatMoney } from '../../domain/money';

export interface FriendLine {
  personId: string;
  name: string;
  /** + they owe me, - I owe them, in `currency`. */
  minor: number;
  currency: string;
  /** Balances in other currencies, not shown on this line. */
  more: number;
  /** Where most of it comes from. */
  groupId: string | null;
  groupName: string | null;
}

export interface StandingData {
  totals: { currency: string; owedToMe: number; iOwe: number }[];
  friends: FriendLine[];
}

const MAX_LINES = 5;
/** Whole rupees where there's no room for paise ("₹2,590"). */
const short = (minor: number, currency: string) => formatMoney(Math.abs(minor), currency, minor % 100 === 0 ? { compact: true } : undefined);

/** For the narrow rows of people: whole rupees only. The exact amount is one tap away. */
const round = (minor: number, currency: string) => formatMoney(Math.abs(minor), currency, { compact: true });

function headline(d: StandingData) {
  const main = d.totals[0];
  const net = main ? main.owedToMe - main.iOwe : 0;
  return {
    main,
    net,
    title: !main ? 'With everyone' : net >= 0 ? 'You will get back' : 'You have to give',
    amount: main ? short(net, main.currency) : 'All settled',
    others: d.totals.slice(1).map((c) => `${c.owedToMe - c.iOwe >= 0 ? 'and get' : 'and give'} ${short(c.owedToMe - c.iOwe, c.currency)}`),
  };
}

const open = (f: FriendLine) => () => (f.groupId ? router.push(`/group/${f.groupId}`) : router.push('/balances'));

export function Standing({ data }: { data: StandingData }) {
  const t = useTheme();
  return t.look === 'bahi' ? <Bahi data={data} /> : t.look === 'station' ? <Station data={data} /> : <Faces data={data} />;
}

function Tools() {
  const t = useTheme();
  return (
    <>
      <IconButton icon="magnifying-glass" label="Search" color={t.headerText} onPress={() => router.push('/search')} />
      <IconButton icon="gear" label="Settings" color={t.headerText} onPress={() => router.push('/settings')} />
    </>
  );
}

function SeeAll({ count, color }: { count: number; color?: string }) {
  const t = useTheme();
  if (count <= MAX_LINES) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/balances')} style={{ minHeight: 44, justifyContent: 'center' }}>
      <T color={color ?? t.primary}>See all {count} balances</T>
    </Pressable>
  );
}

// ------------------------------------------------------------------ Bahi khata
function Bahi({ data }: { data: StandingData }) {
  const t = useTheme();
  const h = headline(data);
  const get = data.friends.filter((f) => f.minor > 0);
  const give = data.friends.filter((f) => f.minor < 0);
  return (
    <>
      <View style={{ backgroundColor: t.header, paddingHorizontal: 38, paddingTop: 24, paddingBottom: 38 }}>
        <Stitches rings={3} inset={7} gap={8} />
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T variant="h2" header color={t.headerText} style={{ flex: 1, fontSize: 25 }}>
            Hisaab
          </T>
          <Tools />
        </View>
        {/* The paper label pasted on the cover. */}
        <View
          accessible
          accessibilityLabel={`${h.title} ${h.amount}`}
          style={{ marginTop: space.sm, marginHorizontal: space.sm, backgroundColor: '#FFE9A8', padding: 4 }}
        >
          <View style={{ borderWidth: 1.5, borderColor: '#7D0B12', alignItems: 'center', paddingVertical: space.sm, paddingHorizontal: space.md }}>
            <T color="#5B0A10">{h.title}</T>
            <T variant="hero" fit color="#7D0B12" style={h.main ? undefined : { fontSize: 34 }}>
              {h.amount}
            </T>
            {h.main ? (
              <T color="#5B0A10" style={{ textAlign: 'center' }}>
                {short(h.main.owedToMe, h.main.currency)} to get, {short(h.main.iOwe, h.main.currency)} to give
              </T>
            ) : null}
            {h.others.map((o) => (
              <T key={o} variant="small" color="#5B0A10">
                {o}
              </T>
            ))}
          </View>
        </View>
      </View>
      {data.friends.length > 0 && (
        <View style={{ paddingHorizontal: space.lg }}>
          <View style={{ flexDirection: 'row' }}>
            <Column title="To get" lines={get} color={t.owed} total={h.main && { minor: h.main.owedToMe, currency: h.main.currency }} />
            <View style={{ width: 4, borderLeftWidth: 1, borderRightWidth: 1, borderColor: t.dark ? '#7A4046' : '#DD8F8F', marginHorizontal: space.md }} />
            <Column title="To give" lines={give} color={t.owe} total={h.main && { minor: h.main.iOwe, currency: h.main.currency }} />
          </View>
          <SeeAll count={data.friends.length} />
        </View>
      )}
    </>
  );
}

function Column({ title, lines, color, total }: { title: string; lines: FriendLine[]; color: string; total?: { minor: number; currency: string } }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <View style={{ minHeight: 42, justifyContent: 'flex-end', paddingBottom: 3, borderBottomWidth: 1, borderBottomColor: t.border }}>
        <T variant="h2" header color={t.title}>
          {title}
        </T>
      </View>
      {lines.slice(0, MAX_LINES).map((f) => (
        <Pressable
          key={f.personId}
          onPress={open(f)}
          accessibilityRole="button"
          accessibilityLabel={`${f.name} ${balancePhrase(f.minor, f.currency)}`}
          style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6, borderBottomWidth: 1, borderBottomColor: t.border }}
        >
          <T variant="h3" numberOfLines={1} style={{ flex: 1 }}>
            {f.name}
          </T>
          <T variant="h3" color={color} style={font.money}>
            {short(f.minor, f.currency)}
          </T>
        </Pressable>
      ))}
      {lines.length === 0 ? (
        <View style={{ minHeight: 44, justifyContent: 'center' }}>
          <T muted>Nobody</T>
        </View>
      ) : null}
      <View style={{ flex: 1 }} />
      {total && (
        <View style={{ borderTopWidth: 1.5, borderTopColor: t.text, borderBottomWidth: 1.5, borderBottomColor: t.text, marginTop: 6, paddingVertical: 4 }}>
          <T variant="h3" color={color} style={{ textAlign: 'right', ...font.money }} accessibilityLabel={`${title}, total ${short(total.minor, total.currency)}`}>
            {short(total.minor, total.currency)}
          </T>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: -5, height: 1.5, backgroundColor: t.text }} />
        </View>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ Station board
function Station({ data }: { data: StandingData }) {
  const t = useTheme();
  const h = headline(data);
  const board = '#131313';
  return (
    <>
      <View style={{ backgroundColor: t.header, paddingHorizontal: 14, paddingBottom: space.lg, borderBottomWidth: 3, borderBottomColor: board }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 4 }}>
          <T variant="h2" header color={t.headerText} style={{ flex: 1 }}>
            Hisaab
          </T>
          <Tools />
        </View>
        <View accessible accessibilityLabel={`${h.title} ${h.amount}`} style={{ borderWidth: 3, borderColor: board, borderRadius: 8, paddingTop: 8, paddingBottom: 4, paddingHorizontal: space.lg, alignItems: 'center' }}>
          <Bolts color={board} />
          <T variant="h3" color={t.headerText}>
            {h.title}
          </T>
          <T variant="hero" fit color={t.headerText} style={h.main ? undefined : { fontSize: 54 }}>
            {h.amount}
          </T>
          {h.others.map((o) => (
            <T key={o} variant="h3" color={t.headerText}>
              {o}
            </T>
          ))}
        </View>
      </View>
      {data.friends.length > 0 && (
        <View style={{ backgroundColor: board, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <View style={{ flexDirection: 'row', paddingVertical: 4 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <T variant="small" color="#C9C6BA" style={{ flex: 1 }}>
              Name
            </T>
            <T variant="small" color="#C9C6BA" style={{ width: 112 }}>
              Group
            </T>
            <T variant="small" color="#C9C6BA" style={{ width: 96, textAlign: 'right' }}>
              Amount
            </T>
          </View>
          {data.friends.slice(0, MAX_LINES).map((f) => (
            <Pressable
              key={f.personId}
              onPress={open(f)}
              accessibilityRole="button"
              accessibilityLabel={`${f.name} ${balancePhrase(f.minor, f.currency)}`}
              style={{ flexDirection: 'row', alignItems: 'center', minHeight: 46, borderTopWidth: 1, borderTopColor: '#45443C' }}
            >
              <T variant="h2" color="#FFFFFF" numberOfLines={1} style={{ flex: 1, paddingRight: 6 }}>
                {f.name}
              </T>
              <T color="#DEDBCF" numberOfLines={1} style={{ width: 112, paddingRight: 6 }}>
                {f.groupName ?? ''}
              </T>
              <T variant="h2" fit color={f.minor < 0 ? '#FF938B' : '#7FE3A4'} style={{ width: 96, textAlign: 'right', ...font.money }}>
                {f.minor < 0 ? '−' : '+'}
                {round(f.minor, f.currency)}
              </T>
            </Pressable>
          ))}
          <SeeAll count={data.friends.length} color="#FFD21C" />
        </View>
      )}
    </>
  );
}

export function Bolts({ color }: { color: string }) {
  const dot = { position: 'absolute' as const, top: 7, width: 7, height: 7, borderRadius: 4, backgroundColor: color };
  return (
    <>
      <View style={[dot, { left: 7 }]} />
      <View style={[dot, { right: 7 }]} />
    </>
  );
}

// ------------------------------------------------------------------ Faces
function Faces({ data }: { data: StandingData }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const h = headline(data);
  const main = h.main;
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg + 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <T variant="h2" header style={{ flex: 1 }}>
          Hisaab
        </T>
        <Tools />
      </View>
      <View accessible accessibilityLabel={`${h.title} ${h.amount}`} style={{ marginTop: space.sm }}>
        <T style={{ fontSize: 18 }}>{h.title}</T>
        <T variant="hero" fit style={h.main ? undefined : { fontSize: 48 }}>
          {h.amount}
        </T>
        {h.others.map((o) => (
          <T key={o} variant="h3" muted>
            {o}
          </T>
        ))}
      </View>
      {main && main.owedToMe + main.iOwe > 0 && (
        <View style={{ flexDirection: 'row', gap: 3, marginTop: space.sm }}>
          {main.iOwe > 0 && <Side label="You owe" amount={short(main.iOwe, main.currency)} flex={Math.max(0.4, main.iOwe / (main.iOwe + main.owedToMe))} bg={t.dark ? '#4A2018' : '#FBDCD4'} fg={t.dark ? '#FFB5A2' : '#A32A12'} start />}
          {main.owedToMe > 0 && <Side label="You’re owed" amount={short(main.owedToMe, main.currency)} flex={Math.max(0.4, main.owedToMe / (main.iOwe + main.owedToMe))} bg={t.dark ? '#173B28' : '#D3ECDC'} fg={t.dark ? '#8FE5B2' : '#14613A'} />}
        </View>
      )}
      {data.friends.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.lg }}>
          {data.friends.slice(0, 8).map((f) => (
            <Pressable
              key={f.personId}
              onPress={open(f)}
              accessibilityRole="button"
              accessibilityLabel={`${f.name} ${balancePhrase(f.minor, f.currency)}`}
              style={({ pressed }) => ({ width: '25%', alignItems: 'center', paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}
            >
              <Avatar name={f.name} size={58} color={colorOf(f.personId)} />
              <T variant="small" numberOfLines={1} style={{ fontWeight: '600', marginTop: 6, maxWidth: 84 }}>
                {f.name}
              </T>
              <T variant="h3" fit color={f.minor < 0 ? t.owe : t.owed} style={{ ...font.money, maxWidth: 84 }}>
                {f.minor < 0 ? '−' : '+'}
                {round(f.minor, f.currency)}
              </T>
            </Pressable>
          ))}
        </View>
      )}
      {data.friends.length > 8 ? <SeeAll count={data.friends.length} /> : null}
    </View>
  );
}

function Side({ label, amount, flex, bg, fg, start }: { label: string; amount: string; flex: number; bg: string; fg: string; start?: boolean }) {
  const [near, far] = [16, 4];
  return (
    <View
      style={{
        flex,
        backgroundColor: bg,
        paddingVertical: 9,
        paddingHorizontal: 14,
        alignItems: start ? 'flex-start' : 'flex-end',
        borderTopLeftRadius: start ? near : far,
        borderBottomLeftRadius: start ? near : far,
        borderTopRightRadius: start ? far : near,
        borderBottomRightRadius: start ? far : near,
      }}
    >
      <T variant="small" color={fg}>
        {label}
      </T>
      <T variant="h3" color={fg} fit style={font.money}>
        {amount}
      </T>
    </View>
  );
}
