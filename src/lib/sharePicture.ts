import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Saves a PNG (base64, as an Svg's toDataURL gives it) in the cache, in place of the last one with that name. Returns its address. */
export async function savePng(fileName: string, base64: string): Promise<string> {
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(base64, { encoding: 'base64' });
  return file.uri;
}

/** Opens the share sheet with a picture. */
export const sharePng = (uri: string, title: string): Promise<void> => Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: title });
