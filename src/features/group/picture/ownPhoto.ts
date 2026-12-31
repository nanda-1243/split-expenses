/**
 * Someone's own photo for the shared cost picture (scenes/photo.ts): one at a time, a shrunk copy in
 * the app's own folder. It stays on this phone: it isn't synced or exported, and Android's backup
 * leaves the folder out (plugins/withoutPhotoBackup.js). Only the finished picture is shared.
 */
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { getOwnPhotoName, setOwnPhotoName } from '../../../db/repo/sceneChoice';
import type { AppDB } from '../../../db/types';
import { deletePhotos, keepShrunk, pickPhoto, type PhotoSource } from '../../../lib/photos';
import { resizeFor } from '../../receipts/paths';

export const OWN_PHOTO_FOLDER = 'picture-photo';
/** Longest side: enough for a picture 1,080 across, and small enough that every phone can hold it in memory (Android halves anything over 2,048). */
const MAX_EDGE = 1600;

/** The photo's address on this phone, or null without one. */
export function ownPhoto(db: AppDB): string | null {
  const name = Platform.OS === 'web' ? null : getOwnPhotoName(db);
  if (!name) return null;
  const file = new File(Paths.document, OWN_PHOTO_FOLDER, name);
  return file.exists ? file.uri : null;
}

/** Takes or chooses a photo and keeps it in place of the last one. Null when nobody picked one: then the last one stays. */
export async function takeOwnPhoto(db: AppDB, source: PhotoSource): Promise<string | null> {
  const asset = await pickPhoto(source);
  if (!asset) return null;
  const last = ownPhoto(db);
  const file = await keepShrunk(asset.uri, OWN_PHOTO_FOLDER, resizeFor(asset.width, asset.height, MAX_EDGE), 0.8);
  setOwnPhotoName(db, file.name);
  if (last) new File(last).delete();
  return file.uri;
}

export function removeOwnPhoto(db: AppDB): void {
  setOwnPhotoName(db, '');
  deletePhotos(OWN_PHOTO_FOLDER);
}
