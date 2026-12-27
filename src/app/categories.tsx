/**
 * Categories: free and unlimited custom categories for expenses and income.
 * Built-ins can be renamed or restyled (their stable id stays) but not removed.
 * Custom ones can be hidden; past entries keep showing them.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { getDb } from '../db/client';
import { CATEGORY_SWATCHES, categoryUsage, createCategory, hideCategory, listCategories, updateCategory } from '../db/repo/categories';
import type { Category } from '../db/schema';
import { useDbQuery } from '../hooks/useDbQuery';
import { Button, Card, Field, Labelled, Row, Screen, SectionHeader, T } from '../ui/components';
import { confirmAction, notify } from '../ui/confirm';
import { Segmented } from '../ui/Segmented';
import { space, useTheme } from '../ui/theme';

type Kind = 'expense' | 'income';

interface Editing {
  id: string | null; // null = new
  name: string;
  icon: string;
  color: string;
  isSystem: boolean;
}

/** Keep only the last typed emoji/character (handles ZWJ sequences where Intl.Segmenter exists). */
function lastGrapheme(v: string): string {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: 'grapheme' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) {
    const parts = [...new Seg(undefined, { granularity: 'grapheme' }).segment(v)];
    return parts.length ? parts[parts.length - 1].segment : '';
  }
  return v.slice(-8);
}

const blank = (): Editing => ({ id: null, name: '', icon: '🏷️', color: CATEGORY_SWATCHES[0], isSystem: false });

export default function Categories() {
  const t = useTheme();
  const [kind, setKind] = useState<Kind>('expense');
  const [editing, setEditing] = useState<Editing | null>(null);
  const { list, usage } = useDbQuery((db) => ({ list: listCategories(db, kind), usage: categoryUsage(db) }), [kind]);

  const save = () => {
    if (!editing) return;
    const { db } = getDb();
    const name = editing.name.trim();
    if (!name) return;
    if (list.some((c) => c.id !== editing.id && c.name.toLowerCase() === name.toLowerCase())) {
      notify('Name already used', `There’s already a “${name}” category.`);
      return;
    }
    try {
      if (editing.id) updateCategory(db, editing.id, { name, icon: editing.icon, color: editing.color });
      else createCategory(db, { name, icon: editing.icon.trim() || '🏷️', color: editing.color, kind });
      setEditing(null);
    } catch (e) {
      notify('Can’t save', e instanceof Error ? e.message : String(e));
    }
  };

  const hide = (c: Category) =>
    confirmAction(`Delete “${c.name}”?`, 'It disappears from pickers. Past entries keep showing it.', 'Delete', () => {
      hideCategory(getDb().db, c.id);
      setEditing(null);
    });

  return (
    <Screen edges={['bottom']}>
      <Segmented
        options={[
          { key: 'expense', label: 'Expense' },
          { key: 'income', label: 'Income' },
        ]}
        value={kind}
        onChange={(k) => {
          setKind(k);
          setEditing(null);
        }}
      />

      {editing ? (
        <Card style={{ marginTop: space.md }}>
          <T variant="h3" style={{ marginBottom: space.sm }}>
            {editing.id ? `Edit ${editing.isSystem ? 'built-in ' : ''}category` : `New ${kind} category`}
          </T>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Field
              accessibilityLabel="Category emoji"
              value={editing.icon}
              onChangeText={(v) => setEditing({ ...editing, icon: lastGrapheme(v) })}
              style={{ width: 64, textAlign: 'center', fontSize: 22 }}
            />
            <View style={{ flex: 1 }}>
              <Field accessibilityLabel="Category name" placeholder="Name, e.g. Pets" value={editing.name} onChangeText={(v) => setEditing({ ...editing, name: v })} autoFocus maxLength={40} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel="Colour">
            {[...new Set([editing.color, ...CATEGORY_SWATCHES])].map((c) => (
              <Pressable
                key={c}
                onPress={() => setEditing({ ...editing, color: c })}
                accessibilityRole="radio"
                accessibilityLabel={`Colour ${c}`}
                accessibilityState={{ selected: editing.color === c }}
                style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c, borderWidth: editing.color === c ? 3 : 0, borderColor: t.text }}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
            <Button title="Cancel" variant="secondary" onPress={() => setEditing(null)} style={{ flex: 1 }} />
            <Button title={editing.id ? 'Save' : 'Add category'} onPress={save} disabled={!editing.name.trim()} style={{ flex: 1 }} />
          </View>
          {editing.id && !editing.isSystem ? (
            <Button title="Delete category" variant="ghost" onPress={() => hide(list.find((c) => c.id === editing.id)!)} style={{ marginTop: space.sm }} />
          ) : null}
          {editing.isSystem ? (
            <T variant="small" muted style={{ marginTop: space.sm }}>
              Built-in categories can be renamed but not deleted.
            </T>
          ) : null}
        </Card>
      ) : (
        <Button title={`＋ New ${kind} category`} variant="secondary" onPress={() => setEditing(blank())} style={{ marginTop: space.md }} />
      )}

      <SectionHeader title={`${list.length} ${kind} categories`} />
      <Card style={{ paddingVertical: 0 }}>
        {list.map((c) => {
          const n = usage.get(c.id) ?? 0;
          return (
            <Row
              key={c.id}
              left={
                <View style={{ width: 36, height: 36, borderRadius: t.radius.md, backgroundColor: c.color + '33', alignItems: 'center', justifyContent: 'center' }}>
                  <Labelled variant="h3" text={c.icon} />
                </View>
              }
              title={c.name}
              subtitle={`${n} ${n === 1 ? 'entry' : 'entries'}${c.isSystem ? ' · built-in' : ''}`}
              onPress={() => setEditing({ id: c.id, name: c.name, icon: c.icon, color: c.color, isSystem: c.isSystem })}
              accessibilityLabel={`${c.name}, ${n} entries. Edit`}
              right={<View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.color }} />}
            />
          );
        })}
      </Card>
    </Screen>
  );
}
