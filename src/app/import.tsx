/**
 * Import expenses from a CSV file (or pasted text): pick which name is you → import.
 * The file itself is never shown: the choices and the Import button (pinned) must be in view at once.
 * If your name isn't set yet it becomes the one you pick; if it differs, you choose which to keep.
 * Duplicates (within the file, or already in the app) are skipped, so re-importing is safe.
 */
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { getDb } from '../db/client';
import { getBaseCurrency } from '../db/repo/fx';
import { applyImport, planImport, type ImportResult } from '../db/repo/importer';
import { parseImport } from '../domain/importCsv';
import { formatMoney } from '../domain/money';
import { compareSelfName, selfName, setSelfName } from '../features/profile/selfName';
import { hapticSuccess } from '../lib/haptics';
import { Button, Card, Chip, Field, SectionHeader, Screen, T } from '../ui/components';
import { NameChoice } from '../features/profile/NameChoice';
import { space, useTheme } from '../ui/theme';

const SAMPLE = `group,date,description,category,amount,currency,paid_by,split
Goa Trip,2026-12-07,Train tickets,Travel,9080,INR,Asha=9080,Asha=2270;Ravi=2270;Me=2270;Kiran=2270
Goa Trip,13/12/2026,Snacks,Food,90,INR,Me,Me;Asha;Ravi`;

/** Best guess for "which name is you": the file name that contains your profile name (or vice versa). */
function guessMe(names: string[], myName: string | null): string | null {
  const m = myName?.trim().toLowerCase();
  if (!m) return null;
  return names.find((n) => n.toLowerCase() === m) ?? names.find((n) => n.toLowerCase().split(' ').includes(m) || m.split(' ').includes(n.toLowerCase())) ?? null;
}

async function readPicked(asset: DocumentPicker.DocumentPickerAsset): Promise<string> {
  if (Platform.OS === 'web' && asset.file) return asset.file.text();
  return new File(asset.uri).text();
}

export default function ImportScreen() {
  const t = useTheme();
  const { db } = getDb();
  const [myName] = useState(() => selfName(db)); // as it was when the screen opened
  const base = getBaseCurrency(db);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [meName, setMeName] = useState<string | null | undefined>(undefined); // undefined = not chosen yet, null = not in the file
  const [keepName, setKeepName] = useState<string | null>(null); // which name to go by, when the two differ
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo(() => (text.trim() ? parseImport(text, base) : null), [text, base]);
  const suggestedMe = useMemo(() => (parsed ? guessMe(parsed.people, myName) : null), [parsed, myName]);
  const chosenMe = meName === undefined ? (suggestedMe ?? undefined) : meName;
  const plan = useMemo(() => (parsed && !result ? planImport(db, parsed, chosenMe ?? null) : null), [db, parsed, chosenMe, result]);
  const nameChoice = compareSelfName(myName ?? '', chosenMe);
  // Nobody is imported by default: without a choice you would be added next to your own name.
  const todo = chosenMe === undefined ? 'Choose which name is you' : nameChoice === 'ask' && !keepName ? 'Choose the name to go by' : null;

  const load = (content: string, file: string | null) => {
    setText(content);
    setFileName(file);
    setMeName(undefined);
    setKeepName(null);
    setResult(null);
  };
  const chooseMe = (n: string | null) => {
    setMeName(n);
    setKeepName(null);
  };

  const pick = async () => {
    setError(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', 'text/plain', 'application/vnd.ms-excel', '*/*'], copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) return;
      const content = await readPicked(res.assets[0]);
      load(content, res.assets[0].name);
    } catch (e) {
      setError(`Couldn’t read that file: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const run = () => {
    if (!parsed || chosenMe === undefined || todo) return;
    const r = applyImport(db, parsed, chosenMe);
    if (r.imported && chosenMe) setSelfName(db, nameChoice === 'take' ? chosenMe : (keepName ?? ''));
    setResult(r);
    if (r.imported) hapticSuccess();
  };

  const total = plan ? plan.rows.filter((p) => p.status === 'new').reduce((a, p) => a + (p.row.type === 'discount' ? -1 : 1) * p.row.amountMinor, 0) : 0;

  const importButton =
    plan && !result ? (
      <>
        <T variant="small" muted style={{ marginBottom: space.xs }}>
          {todo ?? `${formatMoney(total, base)} in all${plan.counts.duplicates ? ` · ${plan.counts.duplicates} duplicate${plan.counts.duplicates > 1 ? 's' : ''} skipped` : ''}`}
        </T>
        <Button title={`Import ${plan.counts.new} expense${plan.counts.new === 1 ? '' : 's'}`} onPress={run} disabled={plan.counts.new === 0 || !!todo} />
      </>
    ) : undefined;

  return (
    <Screen scroll footer={importButton}>
      <T variant="h2" accessibilityRole="header" style={{ marginTop: space.md }}>
        Import expenses
      </T>
      {parsed ? null : (
        <T muted style={{ marginTop: space.xs }}>
          Bring a trip or group over from another app or a spreadsheet. Duplicates are skipped, so importing the same file twice is safe.
        </T>
      )}

      <Card style={{ marginTop: space.md }}>
        {fileName ? (
          <>
            <T variant="h3" numberOfLines={1}>
              {fileName}
            </T>
            <Button title="Choose another file" variant="secondary" onPress={pick} style={{ marginTop: space.sm }} />
          </>
        ) : (
          <>
            <Button title="Choose a CSV file" onPress={pick} />
            <T variant="small" muted style={{ marginTop: space.sm, marginBottom: space.xs }}>
              Or paste the rows here:
            </T>
            <Field
              accessibilityLabel="CSV to import"
              placeholder="group,date,description,category,amount,currency,paid_by,split"
              value={text}
              onChangeText={(v) => load(v, null)}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              style={{ height: 96, textAlignVertical: 'top', fontSize: 13 }}
            />
          </>
        )}
        {error ? <T color={t.danger}>{error}</T> : null}
      </Card>

      {result ? (
        <Card style={{ marginTop: space.md }}>
          <T variant="h3" accessibilityLiveRegion="polite">
            Imported {result.imported} expense{result.imported === 1 ? '' : 's'}
          </T>
          {result.duplicates ? <T muted>Skipped {result.duplicates} duplicate{result.duplicates > 1 ? 's' : ''}</T> : null}
          {result.imported && selfName(db) !== myName ? <T muted>Your name is now {selfName(db)}. You can change it in Settings.</T> : null}
          {result.failed.map((f) => (
            <T key={f.line} variant="small" color={t.danger}>
              Line {f.line}: {f.message}
            </T>
          ))}
          {[...result.groupIds.entries()].map(([name, id]) => (
            <Button key={id} title={`Open ${name}`} variant="secondary" onPress={() => router.replace(`/group/${id}`)} style={{ marginTop: space.sm }} />
          ))}
        </Card>
      ) : null}

      {parsed && parsed.people.length > 0 && !result ? (
        <>
          <SectionHeader title="Which of these is you?" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {parsed.people.map((n) => (
              <Chip key={n} label={n} active={chosenMe === n} onPress={() => chooseMe(n)} accessibilityLabel={`${n} is me`} />
            ))}
            <Chip label="None of them" active={chosenMe === null} onPress={() => chooseMe(null)} />
          </View>
          <T variant="small" muted style={{ marginTop: space.xs }}>
            {chosenMe === null
              ? parsed.groups.every((g) => plan?.existingGroups.has(g))
                ? 'These expenses are added without a share for you.'
                : 'You’ll be added to the group as one more member, with no share in these expenses.'
              : 'Your balances are counted for this name. Everyone else is added to the group by name.'}
          </T>
          {nameChoice === 'ask' && chosenMe ? (
            <NameChoice mine={myName!} offered={chosenMe} from="From the file" value={keepName} onChange={setKeepName} />
          ) : null}
        </>
      ) : null}

      {plan && !result ? (
        <Card style={{ marginTop: space.lg }}>
          {parsed!.groups.map((g) => (
            <T key={g} variant="small" muted>
              {plan.existingGroups.has(g) ? `Adds to your group “${g}”` : `Creates the group “${g}”`}
              {plan.newPeople.get(g)?.length && chosenMe !== undefined ? ` with ${plan.newPeople.get(g)!.join(', ')}` : ''}
            </T>
          ))}
          {plan.rows
            .filter((p) => p.status === 'invalid')
            .map((p) => (
              <T key={p.row.line} variant="small" color={t.danger} style={{ marginTop: space.xs }}>
                Line {p.row.line} skipped: {p.reason}
              </T>
            ))}
        </Card>
      ) : null}

      {parsed && parsed.errors.length > 0 && !result ? (
        <Card style={{ marginTop: space.md }}>
          <T variant="h3" color={t.danger}>
            {parsed.errors.length} line{parsed.errors.length > 1 ? 's' : ''} can’t be imported
          </T>
          {parsed.errors.slice(0, 8).map((e) => (
            <T key={e.line} variant="small" style={{ marginTop: space.xs }}>
              Line {e.line}: {e.message}
            </T>
          ))}
          {parsed.errors.length > 8 ? <T variant="small" muted>…and {parsed.errors.length - 8} more</T> : null}
          <T variant="small" muted style={{ marginTop: space.sm }}>
            The other lines can still be imported.
          </T>
        </Card>
      ) : null}

      {parsed && !parsed.errors.length ? null : (
        <>
          <SectionHeader title="File format" />
          <Card>
            <T variant="small" muted>
              One expense per line. paid_by and split list “Name=amount” separated by “;”. A split with names only (A;B;C) is shared equally; a lone payer name pays everything. Dates: YYYY-MM-DD or DD/MM/YYYY. Currency is optional ({base}). So is “time” (21:30 or 9:30 PM). An optional “type” column set to “deposit” records money handed from paid_by to the person in split, which isn’t counted as spending; “discount” records money paid_by got back on bills, shared by split.
            </T>
            <T variant="small" style={{ marginTop: space.sm, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) }}>
              {SAMPLE}
            </T>
          </Card>
        </>
      )}
    </Screen>
  );
}
