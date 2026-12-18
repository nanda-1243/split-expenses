/** "Share logs" / "Save to Downloads" buttons, usable anywhere (also on the crash screen). */
import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { collectLogs, exportLogsToDownloads, logFileName } from '../../lib/logger';
import { shareTextFile } from '../../lib/share';

// Plain RN views only: this renders on the crash screen, where theme/hooks may be what failed.
export function LogActions({ tint = '#0F766E', textColor = '#111827' }: { tint?: string; textColor?: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const share = async () => {
    setStatus('Preparing…');
    try {
      const text = await collectLogs();
      await shareTextFile(logFileName(), text, 'text/plain');
      setStatus(null);
    } catch (e) {
      setStatus(`Couldn’t share: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const save = async () => {
    const where = await exportLogsToDownloads();
    setStatus(where ? `Saved to ${where}` : 'Couldn’t save to Downloads');
  };
  const button = (label: string, onPress: () => void, primary: boolean) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, backgroundColor: primary ? tint : 'transparent', borderWidth: primary ? 0 : 1, borderColor: tint, alignItems: 'center', marginTop: 8 }}
    >
      <Text style={{ color: primary ? '#FFFFFF' : tint, fontWeight: '600', fontSize: 16 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View>
      {button('Share logs', share, true)}
      {Platform.OS === 'android' ? button('Save logs to Downloads', save, false) : null}
      {status ? <Text style={{ color: textColor, marginTop: 8 }}>{status}</Text> : null}
    </View>
  );
}
