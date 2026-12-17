import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

/** Write text to a cache file and open the OS share sheet (falls back to text share). */
export async function shareTextFile(fileName: string, contents: string, mimeType = 'text/csv'): Promise<void> {
  if (Platform.OS !== 'web' && (await Sharing.isAvailableAsync())) {
    const file = new File(Paths.cache, fileName);
    if (file.exists) file.delete();
    file.create();
    file.write(contents);
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: fileName, UTI: mimeType === 'text/csv' ? 'public.comma-separated-values-text' : undefined });
    return;
  }
  await Share.share({ title: fileName, message: contents });
}
