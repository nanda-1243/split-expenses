/** The top of Home in the four quiet looks. Facts and controls are the same as in Standing.tsx. */
import { Pressable, View } from 'react-native';
import { balancePhrase, T } from '../../ui/components';
import { DoubleRule, Leader, Ornament } from '../../ui/Rules';
import { font, space, useTheme } from '../../ui/theme';
import { headline, MAX_LINES, open, round, SeeAll, short, Tools, type FriendLine, type StandingData } from './standingKit';

const a11y = (f: FriendLine) => ({ onPress: open(f), accessibilityRole: 'button' as const, accessibilityLabel: `${f.name} ${balancePhrase(f.minor, f.currency)}` });
const signed = (f: FriendLine) => `${f.minor < 0 ? '−' : '+'}${round(f.minor, f.currency)}`;

// ------------------------------------------------------------------ Silent
const MOON = 236;

/** A pale moon in the fog holds the one number that matters. */
export function SilentStanding({ data }: { data: StandingData }) {
  const t = useTheme();
  const h = headline(data);
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.sm }}>
        <T variant="h2" header style={{ flex: 1 }}>
          Hisaab
        </T>
        <Tools />
      </View>
      <View
        accessible
        accessibilityLabel={`${h.title} ${h.amount}`}
        style={{ alignSelf: 'center', width: MOON, height: MOON, borderRadius: MOON / 2, backgroundColor: t.panel, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, marginTop: space.xs, marginBottom: space.lg }}
      >
        <T muted>{h.title}</T>
        <T variant="hero" fit style={h.main ? undefined : { fontSize: 32 }}>
          {h.amount}
        </T>
        {h.main ? (
          <T variant="small" muted style={{ textAlign: 'center', marginTop: 2 }}>
            {short(h.main.owedToMe, h.main.currency)} to get{'\n'}
            {short(h.main.iOwe, h.main.currency)} to give
          </T>
        ) : null}
      </View>
      {h.others.map((o) => (
        <T key={o} muted style={{ textAlign: 'center', marginTop: -space.sm, marginBottom: space.md }}>
          {o}
        </T>
      ))}
      {data.friends.length > 0 && (
        <View style={{ backgroundColor: t.panel, borderRadius: t.radius.lg, paddingHorizontal: space.lg + 2, paddingVertical: space.sm }}>
          {data.friends.slice(0, MAX_LINES).map((f) => (
            <Pressable key={f.personId} {...a11y(f)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: space.md, opacity: pressed ? 0.6 : 1 })}>
              <T numberOfLines={1} style={{ flex: 1 }}>
                {f.name}
              </T>
              <T variant="h3" color={f.minor < 0 ? t.owe : t.owed} style={font.money}>
                {signed(f)}
              </T>
            </Pressable>
          ))}
          <SeeAll count={data.friends.length} />
        </View>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ Minimal
/** One thin number, then names and amounts between hairlines. */
export function MinimalStanding({ data }: { data: StandingData }) {
  const t = useTheme();
  const h = headline(data);
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: -8 }}>
        <T variant="h3" header style={{ flex: 1 }}>
          Hisaab
        </T>
        <Tools />
      </View>
      <View accessible accessibilityLabel={`${h.title} ${h.amount}`} style={{ marginTop: space.xl + 4, marginBottom: space.xl }}>
        <T muted>{h.title}</T>
        <T variant="hero" fit color={h.main && h.net < 0 ? t.owe : undefined} style={h.main ? { marginLeft: -4 } : { fontSize: 46, letterSpacing: -1.4 }}>
          {h.amount}
        </T>
        {h.main ? (
          <T muted>
            {short(h.main.owedToMe, h.main.currency)} to get, {short(h.main.iOwe, h.main.currency)} to give
          </T>
        ) : null}
        {h.others.map((o) => (
          <T key={o} muted>
            {o}
          </T>
        ))}
      </View>
      {data.friends.slice(0, MAX_LINES).map((f) => (
        <Pressable key={f.personId} {...a11y(f)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: space.md, borderTopWidth: 1, borderTopColor: t.border, opacity: pressed ? 0.6 : 1 })}>
          <T numberOfLines={1} style={{ flex: 1 }}>
            {f.name}
          </T>
          <T color={f.minor < 0 ? t.owe : t.owed} style={font.money}>
            {signed(f)}
          </T>
        </Pressable>
      ))}
      {data.friends.length > 0 ? <View style={{ height: 1, backgroundColor: t.border }} /> : null}
      <SeeAll count={data.friends.length} />
    </View>
  );
}

// ------------------------------------------------------------------ Professional
const GROUP_W = 116;
const AMOUNT_W = 92;

/** The head of a statement on navy, and the balances as a table on a white sheet. */
export function OfficeStanding({ data }: { data: StandingData }) {
  const t = useTheme();
  const h = headline(data);
  const some = data.friends.length > 0;
  const figure = (label: string, minor: number) => (
    <View style={{ flex: 1 }}>
      <T variant="small" color={t.headerMuted}>
        {label}
      </T>
      <T variant="h2" fit color={t.headerText} style={font.money}>
        {short(minor, h.main!.currency)}
      </T>
    </View>
  );
  return (
    <>
      <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg, paddingBottom: some ? 44 : space.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: -8 }}>
          <T variant="h2" header color={t.headerText} style={{ flex: 1 }}>
            Hisaab
          </T>
          <Tools />
        </View>
        <View accessible accessibilityLabel={`${h.title} ${h.amount}`} style={{ marginTop: space.sm }}>
          <T color={t.headerMuted}>{h.title}</T>
          <T variant="hero" fit color={t.headerText} style={h.main ? font.money : { fontSize: 30 }}>
            {h.amount}
          </T>
          {h.others.map((o) => (
            <T key={o} color={t.headerMuted}>
              {o}
            </T>
          ))}
        </View>
        {h.main ? (
          <View style={{ flexDirection: 'row', marginTop: space.md }}>
            {figure('To get', h.main.owedToMe)}
            <View style={{ width: 1, marginRight: space.lg, backgroundColor: t.headerMuted, opacity: 0.35 }} />
            {figure('To give', h.main.iOwe)}
          </View>
        ) : null}
      </View>
      {some && (
        <View style={{ marginHorizontal: space.lg, marginTop: -28, backgroundColor: t.card, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.panelBorder, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 7, backgroundColor: t.chip }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <T variant="caption" muted style={{ flex: 1 }}>
              Name
            </T>
            <T variant="caption" muted style={{ width: GROUP_W }}>
              Group
            </T>
            <T variant="caption" muted style={{ width: AMOUNT_W, textAlign: 'right' }}>
              Balance
            </T>
          </View>
          {data.friends.slice(0, MAX_LINES).map((f) => (
            <Pressable key={f.personId} {...a11y(f)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: t.border, backgroundColor: pressed ? t.chip : t.card })}>
              <T variant="h3" numberOfLines={1} style={{ flex: 1, paddingRight: 6 }}>
                {f.name}
              </T>
              <T variant="small" muted numberOfLines={1} style={{ width: GROUP_W, paddingRight: 6 }}>
                {f.groupName ?? ''}
              </T>
              <T variant="h3" fit color={f.minor < 0 ? t.owe : t.owed} style={{ width: AMOUNT_W, textAlign: 'right', ...font.money }}>
                {signed(f)}
              </T>
            </Pressable>
          ))}
          {data.friends.length > MAX_LINES ? (
            <View style={{ paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: t.border }}>
              <SeeAll count={data.friends.length} />
            </View>
          ) : null}
        </View>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Classic
/** A letterhead, and the names set like a printed list: dots lead to each amount. */
export function ClassicStanding({ data }: { data: StandingData }) {
  const t = useTheme();
  const h = headline(data);
  return (
    <View style={{ backgroundColor: t.header, paddingHorizontal: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: -8 }}>
        <View style={{ width: 76 }} />
        <T variant="h2" header color={t.headerText} style={{ flex: 1, textAlign: 'center', fontSize: 25 }}>
          Hisaab
        </T>
        <Tools />
      </View>
      <DoubleRule style={{ marginTop: 6 }} />
      <View accessible accessibilityLabel={`${h.title} ${h.amount}`} style={{ alignItems: 'center', paddingTop: space.lg + 2, paddingBottom: space.md }}>
        <T style={{ fontSize: 19 }}>{h.title}</T>
        <T variant="hero" fit color={t.title} style={h.main ? undefined : { fontSize: 42 }}>
          {h.amount}
        </T>
        {h.main ? (
          <T muted>
            {short(h.main.owedToMe, h.main.currency)} to get, {short(h.main.iOwe, h.main.currency)} to give
          </T>
        ) : null}
        {h.others.map((o) => (
          <T key={o} muted>
            {o}
          </T>
        ))}
      </View>
      {data.friends.length > 0 ? (
        <>
          <Ornament width={150} style={{ marginBottom: space.sm }} />
          {data.friends.slice(0, MAX_LINES).map((f) => (
            <Pressable key={f.personId} {...a11y(f)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-end', minHeight: 44, paddingBottom: 9, opacity: pressed ? 0.6 : 1 })}>
              <T variant="h3" numberOfLines={1} style={{ flexShrink: 1 }}>
                {f.name}
              </T>
              {f.groupName ? (
                <T variant="small" muted numberOfLines={1} style={{ flexShrink: 2, paddingLeft: 7, paddingBottom: 1 }}>
                  {f.groupName}
                </T>
              ) : null}
              <Leader />
              <T variant="h3" color={f.minor < 0 ? t.owe : t.owed} style={font.money}>
                {signed(f)}
              </T>
            </Pressable>
          ))}
          <SeeAll count={data.friends.length} />
        </>
      ) : null}
    </View>
  );
}
