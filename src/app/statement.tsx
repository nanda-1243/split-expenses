/**
 * Monthly (or any-range) statement as a PDF. Built entirely on the phone from
 * the local ledger; nothing is uploaded. Native: expo-print renders the HTML to
 * a PDF file, then the share sheet opens. Web: the HTML is printed from a
 * hidden iframe (the browser's "Save as PDF"), because expo-print on web
 * would print the whole app window instead.
 */
import { format } from 'date-fns';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { PeriodPicker } from '../features/reports/PeriodPicker';
import { isValidIsoDate, monthRangeOf, selectionLabel, selectionRange, type Selection } from '../features/reports/range';
import { loadStatement, statementFileName } from '../features/reports/statementData';
import { statementHtml } from '../features/reports/statementHtml';
import { formatMoney } from '../domain/money';
import { useDbQuery } from '../hooks/useDbQuery';
import { shareTextFile } from '../lib/share';
import { Button, Card, SectionHeader, Screen, T } from '../ui/components';
import { font, space, useTheme } from '../ui/theme';

const today = () => format(new Date(), 'yyyy-MM-dd');

/** A whole calendar month opens as "Month" mode; anything else as a custom range. */
function initialSelection(from?: string, to?: string): Selection {
  if (from && to && isValidIsoDate(from) && isValidIsoDate(to) && from <= to) {
    const ym = from.slice(0, 7);
    const m = monthRangeOf(ym);
    return m.from === from && m.to === to ? { kind: 'month', ym } : { kind: 'range', from, to };
  }
  return { kind: 'month', ym: today().slice(0, 7) };
}

function printHtmlOnWeb(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    frame.srcdoc = html;
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        resolve();
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      } finally {
        // Give the print dialog time to snapshot the document before removing it.
        setTimeout(() => frame.remove(), 60_000);
      }
    };
    document.body.appendChild(frame);
  });
}

export default function StatementScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ from?: string; to?: string }>();
  const [sel, setSel] = useState<Selection>(() => initialSelection(params.from, params.to));
  const [busy, setBusy] = useState<'pdf' | 'html' | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const label = selectionLabel(sel);
  const data = useDbQuery((db, me) => loadStatement(db, me, selectionRange(sel), label, today()), [sel, label]);
  const fmt = (v: number) => formatMoney(v, data.currency);
  const range = selectionRange(sel);

  const exportPdf = async () => {
    setBusy('pdf');
    setMessage(null);
    try {
      const html = statementHtml(data);
      if (Platform.OS === 'web') {
        await printHtmlOnWeb(html);
        setMessage({ text: 'Opened the print dialog. Choose “Save as PDF” to keep a copy.' });
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: statementFileName(range, 'pdf') });
        } else {
          setMessage({ text: `Saved to ${uri}` });
        }
      }
    } catch (e) {
      setMessage({ text: `Couldn’t create the PDF: ${e instanceof Error ? e.message : String(e)}`, error: true });
    } finally {
      setBusy(null);
    }
  };

  const shareHtml = async () => {
    setBusy('html');
    setMessage(null);
    try {
      await shareTextFile(statementFileName(range, 'html'), statementHtml(data), 'text/html');
    } catch (e) {
      setMessage({ text: `Couldn’t share: ${e instanceof Error ? e.message : String(e)}`, error: true });
    } finally {
      setBusy(null);
    }
  };

  const tt = data.totals;
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'Statement' }} />
      <T muted>A printable summary of your money for any month or range: totals, categories, every expense with your share, and settle-ups. Made on your phone.</T>

      <PeriodPicker sel={sel} onChange={setSel} />

      <SectionHeader title="Preview" />
      <Card>
        <T variant="h3">{label}</T>
        <View style={{ marginTop: space.sm, gap: 6 }}>
          <Line label="True spending (your share)" value={fmt(tt.trueSpending)} />
          <Line label="Cash out (paid + settled)" value={fmt(tt.cashOut)} />
          <Line label="Income" value={fmt(tt.income)} color={t.owed} />
          <Line label={tt.net >= 0 ? 'Kept' : 'Overspent'} value={fmt(Math.abs(tt.net))} color={tt.net >= 0 ? t.owed : t.owe} />
        </View>
        <T variant="small" muted style={{ marginTop: space.md }}>
          {data.expenses.length} expense{data.expenses.length === 1 ? '' : 's'} · {data.categories.length} categor{data.categories.length === 1 ? 'y' : 'ies'} · {data.settlements.length} settle-up
          {data.settlements.length === 1 ? '' : 's'} · {data.groups.length} group balance{data.groups.length === 1 ? '' : 's'}
        </T>
      </Card>

      <Button title={busy === 'pdf' ? 'Preparing PDF…' : 'Export PDF'} onPress={exportPdf} disabled={busy !== null} style={{ marginTop: space.md }} />
      <Button title={busy === 'html' ? 'Preparing…' : 'Share as HTML'} variant="secondary" onPress={shareHtml} disabled={busy !== null} style={{ marginTop: space.sm }} />
      {message ? (
        <View accessibilityRole={message.error ? 'alert' : undefined} accessibilityLiveRegion="polite" style={{ marginTop: space.md }}>
          <T color={message.error ? t.danger : undefined} muted={!message.error}>
            {message.text}
          </T>
        </View>
      ) : null}
    </Screen>
  );
}

function Line({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
      <T style={{ flex: 1 }}>{label}</T>
      <T color={color} style={font.money}>
        {value}
      </T>
    </View>
  );
}
