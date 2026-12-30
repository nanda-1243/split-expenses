/**
 * "Older bank messages": how far back, the button, and what came of it. Used in the Bills inbox and on the
 * Bank SMS screen, and only where SMS access is already allowed: the disclosure and Android's question are on
 * the Bank SMS screen.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../../db/client';
import { Button, Chip, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { describeBackfill, lastBackfill, LOOK_BACK, lookBackWords, type BackfillResult } from './ingest';
import { importRecentSms } from './native';

export function OlderMessages() {
  const t = useTheme();
  const [last, setLast] = useState<BackfillResult | null>(() => lastBackfill(getDb().db));
  // Someone who has the last 90 days wants the next step, not the same again.
  const [days, setDays] = useState<number>(() => LOOK_BACK.find((l) => l.days > (last?.days ?? 0))?.days ?? LOOK_BACK[LOOK_BACK.length - 1].days);
  const [reading, setReading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const read = async () => {
    setError(null);
    setReading(0);
    try {
      const r = await importRecentSms(getDb().db, days, setReading);
      if (r) setLast(r);
      else setError('SMS access is off, so nothing could be read.');
    } catch (e) {
      setError(`Couldn’t read all your messages: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setReading(null);
    }
  };

  return (
    <View>
      <View accessibilityRole="radiogroup" accessibilityLabel="How far back" style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {LOOK_BACK.map((l) => (
          <Chip key={l.days} label={l.label} accessibilityLabel={`Go back ${l.label}`} active={days === l.days} onPress={reading === null ? () => setDays(l.days) : undefined} />
        ))}
      </View>
      <Button title={reading !== null ? `Reading… ${reading} checked` : 'Find older payments'} onPress={() => void read()} disabled={reading !== null} accessibilityLabel={reading !== null ? undefined : `Find payments from ${lookBackWords(days)}`} />
      {error ? (
        <T variant="small" color={t.danger} style={{ marginTop: space.sm }} accessibilityLiveRegion="polite">
          {error}
        </T>
      ) : last ? (
        <T variant="small" style={{ marginTop: space.sm }} accessibilityLiveRegion="polite">
          {describeBackfill(last)}
        </T>
      ) : null}
    </View>
  );
}
