/** Photos from the camera or the phone's own photos, and the shrunk copies the app keeps of them. */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { notify } from '../ui/confirm';
import { uuidv7 } from './id';

export type PhotoSource = 'camera' | 'library';

/** The photo someone takes or chooses, or null when they don't. Choosing uses the phone's own picker, which needs no permission. */
export async function pickPhoto(source: PhotoSource): Promise<ImagePicker.ImagePickerAsset | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      notify('Camera access needed', 'Allow camera access in your phone’s settings to take a photo here.');
      return null;
    }
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  return res.canceled ? null : (res.assets[0] ?? null);
}

/** A folder of the app, under its documents. */
export function photoFolder(name: string): Directory {
  const dir = new Directory(Paths.document, name);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Saves a smaller JPEG of a picked photo in one of the app's folders, under a name of its own. Only the picture is copied, not where or when it was taken. */
export async function keepShrunk(sourceUri: string, folder: string, resize: { width: number } | { height: number } | null, quality: number): Promise<File> {
  try {
    const ctx = ImageManipulator.manipulate(sourceUri);
    if (resize) ctx.resize(resize);
    const image = await ctx.renderAsync();
    const saved = await image.saveAsync({ compress: quality, format: SaveFormat.JPEG });
    const dest = new File(photoFolder(folder), `${uuidv7()}.jpg`);
    await new File(saved.uri).move(dest);
    return dest;
  } finally {
    // The picker leaves a full-size copy of the photo in the cache, location and all.
    const copy = sourceUri.includes('/ImagePicker/') ? new File(sourceUri) : null;
    if (copy?.exists) copy.delete();
  }
}

/** Deletes one of those folders with every photo in it. */
export function deletePhotos(folder: string): void {
  const dir = new Directory(Paths.document, folder);
  if (dir.exists) dir.delete();
}
