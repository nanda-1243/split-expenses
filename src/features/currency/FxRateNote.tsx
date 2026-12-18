/**
 * The exchange-rate line under a foreign-currency amount: shows the rate that will be saved
 * (ECB/cached, the entry's saved snapshot, or one the user typed), its base-currency value, and
 * lets the user override it. Offline with no rate, it asks for one, offering the last known rate.
 */
import { Pressable, TextInput, View } from 'react-native';
import { currencyInfo } from '../../domain/currencies';
import { convertMinor, formatRate, fromMinorFactor, parseRate, toMinorFactor } from '../../domain/fx';
import { formatMoney } from '../../domain/money';
import { prettyDate } from '../../lib/dates';
import { T } from '../../ui/components';
import { font, radius, space, useTheme } from '../../ui/theme';
import type { FxRateState } from './useFxRate';

export interface FxChoice {
  /** 1 `from` = rateMajor `base`; null = unknown (saving must wait for a rate). */
  rateMajor: number | null;
  /** fx_rate_to_base to save (minor factor), or null when unknown. */
  factor: number | null;
  origin: 'base' | 'kept' | 'manual' | 'auto' | 'none';
}

/**
 * Which rate an entry will be saved with. Precedence: same currency → 1; a typed rate; the
 * snapshot already saved on the entry (edit); the cached/fetched rate; else none.
 */
export function chooseFx(args: { from: string; base: string; fx: FxRateState; manualText: string | null; keptFactor: number | null }): FxChoice {
  const { from, base, fx, manualText, keptFactor } = args;
  if (from === base) return { rateMajor: 1, factor: 1, origin: 'base' };
  if (manualText !== null) {
    const r = parseRate(manualText);
    return r === null ? { rateMajor: null, factor: null, origin: 'manual' } : { rateMajor: r, factor: toMinorFactor(r, from, base), origin: 'manual' };
  }
  if (keptFactor !== null && keptFactor > 0) return { rateMajor: fromMinorFactor(keptFactor, from, base), factor: keptFactor, origin: 'kept' };
  if (fx.lookup.rate !== null) return { rateMajor: fx.lookup.rate, factor: toMinorFactor(fx.lookup.rate, from, base), origin: 'auto' };
  return { rateMajor: null, factor: null, origin: 'none' };
}

export function FxRateNote({
  from,
  base,
  amountMinor,
  fx,
  choice,
  manualText,
  onManualText,
}: {
  from: string;
  base: string;
  amountMinor: number;
  fx: FxRateState;
  choice: FxChoice;
  manualText: string | null;
  /** null = go back to the automatic / saved rate */
  onManualText: (text: string | null) => void;
}) {
  const t = useTheme();
  if (from === base) return null;
  const fromInfo = currencyInfo(from);
  const baseInfo = currencyInfo(base);
  const converted = choice.factor !== null && amountMinor > 0 ? formatMoney(convertMinor(amountMinor, choice.factor), base) : null;
  const link = (label: string, onPress: () => void, a11y?: string) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y ?? label} hitSlop={8}>
      <T variant="small" color={t.primary} style={{ fontWeight: '600' }}>
        {label}
      </T>
    </Pressable>
  );

  const source =
    choice.origin === 'kept' ? 'saved with this entry'
    : choice.origin === 'auto' && fx.lookup.asOf ? `ECB, ${prettyDate(fx.lookup.asOf)}`
    : choice.origin === 'manual' ? 'your rate'
    : '';

  const editing = manualText !== null || choice.origin === 'none';
  return (
    <View
      style={{ alignSelf: 'center', alignItems: 'center', marginTop: -space.sm, marginBottom: space.md, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: t.chip, maxWidth: 360 }}
    >
      {editing ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <T variant="small">1 {from} = {baseInfo.symbol}</T>
            <TextInput
              accessibilityLabel={`Exchange rate: ${baseInfo.name} per ${fromInfo.name}`}
              value={manualText ?? ''}
              onChangeText={(v) => onManualText(v)}
              keyboardType="decimal-pad"
              placeholder={fx.lastKnown?.rate ? formatRate(fx.lastKnown.rate) : 'rate'}
              placeholderTextColor={t.textMuted}
              style={{ minWidth: 80, marginLeft: 4, paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: t.inputBorder, backgroundColor: t.card, color: t.text, ...font.money }}
            />
          </View>
          {choice.origin === 'none' || (choice.origin === 'manual' && choice.rateMajor === null) ? (
            <T variant="small" muted style={{ marginTop: 4, textAlign: 'center' }}>
              {fx.status === 'loading' ? 'Looking up the rate…' : fx.status === 'failed' || fx.lookup.rate === null ? 'No rate available right now. Type the rate you paid at.' : 'Enter a rate above zero.'}
            </T>
          ) : converted ? (
            <T variant="small" muted style={{ marginTop: 4 }}>
              ≈ {converted}
            </T>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.md, marginTop: 4 }}>
            {manualText === null && fx.lastKnown?.rate ? link(`Use ${formatRate(fx.lastKnown.rate)}${fx.lastKnown.asOf ? ` (${prettyDate(fx.lastKnown.asOf)})` : ''}`, () => onManualText(formatRate(fx.lastKnown!.rate!)), 'Use the last known rate') : null}
            {fx.status === 'failed' ? link('Retry', fx.retry, 'Retry fetching the exchange rate') : null}
            {manualText !== null && (fx.lookup.rate !== null || choice.origin !== 'none') ? link('Use automatic rate', () => onManualText(null)) : null}
          </View>
        </>
      ) : (
        <>
          <T variant="small" style={font.money}>
            1 {from} = {baseInfo.symbol}
            {formatRate(choice.rateMajor ?? 0)}
            {source ? <T variant="small" muted>{` · ${source}`}</T> : null}
          </T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: 2 }}>
            {converted ? (
              <T variant="small" muted>
                ≈ {converted}
              </T>
            ) : null}
            {link('Edit rate', () => onManualText(formatRate(choice.rateMajor ?? 0)), 'Edit exchange rate')}
          </View>
        </>
      )}
    </View>
  );
}
