import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { getDb } from '../../db/client';
import { getPerson, updatePerson } from '../../db/repo/people';
import { isValidVpa } from '../../domain/upi';
import { Button, Field, Screen, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { goBack } from '../../lib/nav';

export default function EditPerson() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const person = getPerson(getDb().db, id);
  const [name, setName] = useState(person?.displayName ?? '');
  const [upi, setUpi] = useState(person?.upiVpa ?? '');
  const [phone, setPhone] = useState(person?.phone ?? '');
  if (!person) return <T>Person not found</T>;
  const upiBad = !!upi.trim() && !isValidVpa(upi);

  return (
    <Screen edges={['bottom']}>
      <Field label="Name" value={name} onChangeText={setName} />
      <Field label="UPI ID" placeholder="name@okicici" autoCapitalize="none" keyboardType="email-address" value={upi} onChangeText={setUpi} />
      {upiBad && <T color={t.danger}>That doesn’t look like a UPI ID (format: name@bank).</T>}
      <Field label="Phone (optional)" keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
      <Button
        title="Save"
        disabled={!name.trim() || upiBad}
        style={{ marginTop: space.lg }}
        onPress={() => {
          updatePerson(getDb().db, id, { displayName: name, upiVpa: upi || null, phone: phone || null });
          goBack();
        }}
      />
    </Screen>
  );
}
