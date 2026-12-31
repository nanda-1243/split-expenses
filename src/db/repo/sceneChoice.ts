/** The background last picked for the shared cost picture, for each kind of group, and the person's own photo for it. They stay on this phone. */
import type { GroupType } from '../schema';
import type { AppDB } from '../types';
import { getSetting, setSetting, type DbOrTx } from './common';

const sceneKey = (type: GroupType) => `picture_scene:${type}`;

export const getSceneChoice = (db: DbOrTx, type: GroupType): string | null => getSetting(db, sceneKey(type)) ?? null;

export const setSceneChoice = (db: AppDB, type: GroupType, sceneId: string): void => setSetting(db, sceneKey(type), sceneId);

/** Cleared with the phone's data (sync/account.ts). */
export const OWN_PHOTO_KEY = 'picture_photo';

/** The photo's file name: on iPhones the folder's address changes with every update. */
export const getOwnPhotoName = (db: DbOrTx): string | null => getSetting(db, OWN_PHOTO_KEY) || null;

export const setOwnPhotoName = (db: AppDB, name: string): void => setSetting(db, OWN_PHOTO_KEY, name);
