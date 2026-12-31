/** Take, choose or remove the photo behind the picture. */
import { useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../../../db/client';
import type { PhotoSource } from '../../../lib/photos';
import { Button, T } from '../../../ui/components';
import { notify } from '../../../ui/confirm';
import { space } from '../../../ui/theme';
import { removeOwnPhoto, takeOwnPhoto } from './ownPhoto';

export function PhotoButtons({ has, onPhoto }: { has: boolean; onPhoto: (uri: string | null) => void }) {
  const [busy, setBusy] = useState<PhotoSource | null>(null);
  const take = async (source: PhotoSource) => {
    setBusy(source);
    try {
      const uri = await takeOwnPhoto(getDb().db, source);
      if (uri) onPhoto(uri);
    } catch (e) {
      notify('Couldn’t use that photo', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const button = (title: string, source: PhotoSource) => (
    <Button title={title} variant="secondary" loading={busy === source} disabled={!!busy && busy !== source} onPress={() => void take(source)} style={{ flexGrow: 1, paddingVertical: 8 }} />
  );
  return (
    <View style={{ marginTop: space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {button('📷 Take photo', 'camera')}
        {button('🖼️ Choose photo', 'library')}
        {has ? (
          <Button
            title="Remove photo"
            variant="ghost"
            disabled={!!busy}
            onPress={() => {
              removeOwnPhoto(getDb().db);
              onPhoto(null);
            }}
            style={{ flexGrow: 1, paddingVertical: 8 }}
          />
        ) : null}
      </View>
      <T variant="small" muted style={{ marginTop: space.xs }}>
        The photo stays on this phone. Only the finished picture is shared.
      </T>
    </View>
  );
}
