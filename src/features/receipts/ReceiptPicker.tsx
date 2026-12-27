/**
 * Attach a receipt photo to an expense: camera or library → resized JPEG in
 * the app's documents folder. Uploading happens later, during sync.
 */
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import { getSupabase } from '../../lib/supabase';
import { useAuth } from '../../sync/auth';
import { Button, Labelled, T } from '../../ui/components';
import { notify } from '../../ui/confirm';
import { space, useTheme } from '../../ui/theme';
import { isLocalReceipt, storagePathOf } from './paths';
import { cachedReceiptFor, processReceipt } from './storage';
import { signedReceiptUrl } from './upload';

export function ReceiptPicker({ value, onChange, expenseId }: { value: string | null; onChange: (uri: string | null) => void; expenseId?: string }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const display = useReceiptDisplayUri(value, expenseId);

  if (Platform.OS === 'web') {
    return value ? (
      <T variant="small" muted style={{ marginTop: space.md }}>
        🧾 This expense has a receipt. Open it in the mobile app.
      </T>
    ) : null;
  }

  const pick = async (source: 'camera' | 'library') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          notify('Camera access needed', 'Allow camera access in your phone’s settings to photograph receipts.');
          return;
        }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };
      const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = res.canceled ? undefined : res.assets[0];
      if (!asset) return;
      setBusy(true);
      onChange(await processReceipt(asset.uri, asset.width, asset.height));
    } catch (e) {
      notify('Couldn’t attach the receipt', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: space.md }}>
      <T variant="small" muted style={{ marginBottom: space.xs }}>
        Receipt (optional)
      </T>
      {value ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Pressable
            onPress={() => setExpanded((x) => !x)}
            accessibilityRole="imagebutton"
            accessibilityLabel={expanded ? 'Receipt photo, tap to shrink' : 'Receipt photo, tap to enlarge'}
          >
            {display ? (
              <Image
                source={{ uri: display }}
                style={{ width: expanded ? 280 : 64, height: expanded ? 373 : 86, borderRadius: t.radius.sm, backgroundColor: t.chip }}
                resizeMode="cover"
              />
            ) : (
              <View style={{ width: 64, height: 86, borderRadius: t.radius.sm, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}>
                <Labelled text="🧾" />
              </View>
            )}
          </Pressable>
          <View style={{ flex: 1, gap: space.xs }}>
            <T variant="small" muted>
              {isLocalReceipt(value) ? 'Saved on this phone · uploads when you sync' : 'Backed up to your account'}
            </T>
            <Button title="Remove receipt" variant="ghost" onPress={() => onChange(null)} />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="📷 Take photo" variant="secondary" onPress={() => void pick('camera')} loading={busy} style={{ flex: 1 }} />
          <Button title="🖼️ Choose photo" variant="secondary" onPress={() => void pick('library')} disabled={busy} style={{ flex: 1 }} />
        </View>
      )}
    </View>
  );
}

/**
 * What to show for a stored receipt: the local file when we have one (pending,
 * or cached after upload), else a short-lived signed URL when signed in.
 */
function useReceiptDisplayUri(value: string | null, expenseId?: string): string | null {
  const auth = useAuth();
  const path = storagePathOf(value);
  const cached = path && expenseId && Platform.OS !== 'web' ? cachedReceiptFor(expenseId) : null;
  const [signed, setSigned] = useState<{ path: string; url: string | null } | null>(null);
  const needsRemote = !!path && !cached && !!auth.user;

  useEffect(() => {
    if (!needsRemote || !path) return;
    const client = getSupabase();
    if (!client) return;
    let alive = true;
    signedReceiptUrl(client, path).then((url) => {
      if (alive) setSigned({ path, url });
    });
    return () => {
      alive = false;
    };
  }, [needsRemote, path]);

  if (!value) return null;
  if (isLocalReceipt(value)) return value;
  if (cached) return cached;
  return signed && signed.path === path ? signed.url : null;
}
