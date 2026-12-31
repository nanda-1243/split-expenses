/** Erases this phone: the ledger (account.ts) and the photos kept in the app's folders. */
import { Platform } from 'react-native';
import type { AppDB } from '../db/types';
import { OWN_PHOTO_FOLDER } from '../features/group/picture/ownPhoto';
import { RECEIPT_FOLDER } from '../features/receipts/storage';
import { deletePhotos } from '../lib/photos';
import { eraseLocalDataAndReset } from './account';

export function erasePhone(db: AppDB): void {
  // Browsers have no photos. First, so that nothing is erased yet if a photo can't be.
  if (Platform.OS !== 'web') for (const folder of [RECEIPT_FOLDER, OWN_PHOTO_FOLDER]) deletePhotos(folder);
  eraseLocalDataAndReset(db);
}
