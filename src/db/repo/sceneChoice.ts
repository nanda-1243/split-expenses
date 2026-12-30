/** The scene last picked for the shared cost picture, for each kind of group. It stays on this phone. */
import type { GroupType } from '../schema';
import type { AppDB } from '../types';
import { getSetting, setSetting, type DbOrTx } from './common';

const sceneKey = (type: GroupType) => `picture_scene:${type}`;

export const getSceneChoice = (db: DbOrTx, type: GroupType): string | null => getSetting(db, sceneKey(type)) ?? null;

export const setSceneChoice = (db: AppDB, type: GroupType, sceneId: string): void => setSetting(db, sceneKey(type), sceneId);
