/**
 * Shared period control for Insights and statements: "Month" (stepper, no
 * future months) or "Custom range" (presets + validated From/To fields).
 */
import { format } from 'date-fns';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Card, Chip, Field, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { daysInRange, monthLong, PRESETS, presetRange, selectionLabel, validateRange, ymAdd, type Selection } from './range';

// Module-level helpers keep the clock out of the render body.
const currentYm = () => format(new Date(), 'yyyy-MM');
const today = () => format(new Date(), 'yyyy-MM-dd');

/**
 * Month stepper, or a custom range with presets. The applied selection only
 * changes on Apply / preset tap, so half-typed dates never hit the queries.
 */
export function PeriodPicker({ sel, onChange }: { sel: Selection; onChange: (s: Selection) => void }) {
  const isCurrent = sel.kind === 'month' && sel.ym === currentYm();
  const t = useTheme();
  const [draft, setDraft] = useState(() => presetRange('last30', today()));
  const [error, setError] = useState<string | null>(null);
  const applyRange = (from: string, to: string) => {
    const problem = validateRange(from, to, today());
    setError(problem);
    if (!problem) onChange({ kind: 'range', from, to });
  };

  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ flexDirection: 'row' }}>
        <Chip label="Month" active={sel.kind === 'month'} onPress={() => sel.kind !== 'month' && onChange({ kind: 'month', ym: currentYm() })} />
        <Chip
          label="Custom range"
          active={sel.kind === 'range'}
          onPress={() => {
            if (sel.kind === 'range') return;
            setError(null);
            onChange({ kind: 'range', ...draft });
          }}
        />
      </View>

      {sel.kind === 'month' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm }}>
          <StepButton label="‹" a11y="Previous month" onPress={() => onChange({ kind: 'month', ym: ymAdd(sel.ym, -1) })} />
          <T variant="h3" style={{ flex: 1, textAlign: 'center' }}>
            {monthLong(sel.ym)}
          </T>
          <StepButton label="›" a11y="Next month" disabled={isCurrent} onPress={() => onChange({ kind: 'month', ym: ymAdd(sel.ym, 1) })} />
        </View>
      ) : (
        <Card style={{ marginTop: space.sm }}>
          <T variant="h3" style={{ marginBottom: space.sm }}>
            {selectionLabel(sel)} · {daysInRange(sel)} day{daysInRange(sel) === 1 ? '' : 's'}
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.xs }}>
            {PRESETS.map((p) => (
              <Chip
                key={p.key}
                label={p.label}
                onPress={() => {
                  const r = presetRange(p.key, today());
                  setDraft(r);
                  applyRange(r.from, r.to);
                }}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <View style={{ flex: 1 }}>
              <Field label="From" value={draft.from} onChangeText={(v) => setDraft({ ...draft, from: v.trim() })} placeholder="YYYY-MM-DD" accessibilityLabel="From date" autoCapitalize="none" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="To" value={draft.to} onChangeText={(v) => setDraft({ ...draft, to: v.trim() })} placeholder="YYYY-MM-DD" accessibilityLabel="To date" autoCapitalize="none" />
            </View>
          </View>
          {error ? (
            <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginBottom: space.sm }}>
              <T color={t.danger}>{error}</T>
            </View>
          ) : null}
          <Button title="Apply range" onPress={() => applyRange(draft.from, draft.to)} />
        </Card>
      )}
    </View>
  );
}

/** ‹ or › beside a month. */
export function StepButton({ label, a11y, onPress, disabled }: { label: string; a11y: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={10}
      style={{ width: 44, height: 36, borderRadius: t.radius.md, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }}
    >
      <T variant="h2">{label}</T>
    </Pressable>
  );
}

