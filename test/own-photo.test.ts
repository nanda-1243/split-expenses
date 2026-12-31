/** The photo behind the cost picture: one, shrunk, kept on the phone until it's changed, removed or everything is erased. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../app.json';
import type { AppDB } from '../src/db/types';
import { makeDb } from './helpers';
import { files } from './support/fakeFiles';

const at = { os: 'android', granted: true, picked: null as null | { uri: string; width: number; height: number }, broken: false, log: [] as string[] };
vi.mock('expo-file-system', () => import('./support/fakeFiles'));
vi.mock('react-native', () => ({ Platform: { get OS() { return at.os; } }, Alert: { alert: (title: string) => at.log.push(`notice: ${title}`) } }));
vi.mock('expo-image-picker', () => {
  const pick = (from: string) => async (o: { mediaTypes: string[]; exif?: boolean }) => (at.log.push(`${from}: ${o.mediaTypes}`), at.picked ? { canceled: false, assets: [at.picked] } : { canceled: true, assets: null });
  return { requestCameraPermissionsAsync: async () => (at.log.push('asked for the camera'), { granted: at.granted }), launchCameraAsync: pick('camera'), launchImageLibraryAsync: pick('photos') };
});
vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: (uri: string) => {
      const steps: string[] = [];
      const ctx = {
        resize: (s: object) => (steps.push(JSON.stringify(s)), ctx),
        renderAsync: async () => {
          if (at.broken) throw new Error('Could not decode the image');
          return { saveAsync: async (o: { format: string }) => (files.set('file:///cache/tmp.jpg', `${uri} ${steps.join()} ${o.format}`), { uri: 'file:///cache/tmp.jpg' }) };
        },
      };
      return ctx;
    },
  },
}));

const { OWN_PHOTO_FOLDER, ownPhoto, removeOwnPhoto, takeOwnPhoto } = await import('../src/features/group/picture/ownPhoto');
const { erasePhone } = await import('../src/sync/erase');
const { processReceipt } = await import('../src/features/receipts/storage');

let db: AppDB;
beforeEach(() => {
  db = makeDb().db as AppDB;
  files.clear();
  Object.assign(at, { os: 'android', granted: true, broken: false, log: [], picked: { uri: 'content://photos/1', width: 4000, height: 3000 } });
});
const kept = () => [...files.keys()].filter((f) => f.endsWith('.jpg'));

describe('your own photo', () => {
  it('is shrunk, kept on the phone, and still there next time', async () => {
    expect(ownPhoto(db)).toBeNull();
    const uri = await takeOwnPhoto(db, 'library');
    expect(uri).toMatch(/^file:\/\/\/documents\/picture-photo\/.+\.jpg$/);
    expect(files.get(uri!)).toBe('content://photos/1 {"width":1600} jpeg');
    expect(ownPhoto(db)).toBe(uri);
    expect(kept()).toEqual([uri]);
    expect(at.log).toEqual(['photos: images']); // the phone's own chooser needs no permission
  });

  it('is replaced by the next one, at a new address, and the old one is deleted', async () => {
    const first = await takeOwnPhoto(db, 'library');
    at.picked = { uri: 'content://photos/2', width: 900, height: 1200 };
    const second = await takeOwnPhoto(db, 'camera');
    expect(second).not.toBe(first);
    expect(files.get(second!)).toBe('content://photos/2  jpeg'); // small enough as it is
    expect([ownPhoto(db), kept()]).toEqual([second, [second]]);
    expect(at.log.slice(1)).toEqual(['asked for the camera', 'camera: images']);
  });

  it.each([
    ['the camera isn’t allowed', () => (at.granted = false), ['asked for the camera', 'notice: Camera access needed']],
    ['nobody picks one', () => (at.picked = null), ['asked for the camera', 'camera: images']],
  ])('stays as it was when %s', async (_, change, log) => {
    const before = await takeOwnPhoto(db, 'library');
    at.log = [];
    change();
    expect(await takeOwnPhoto(db, 'camera')).toBeNull();
    expect([ownPhoto(db), kept(), at.log]).toEqual([before, [before], log]);
  });

  it('stays as it was when the new one can’t be read', async () => {
    const before = await takeOwnPhoto(db, 'library');
    at.broken = true;
    await expect(takeOwnPhoto(db, 'library')).rejects.toThrow('Could not decode');
    expect([ownPhoto(db), kept()]).toEqual([before, [before]]);
  });

  it('leaves no full-size copy behind: the phone’s chooser makes one, with the place it was taken', async () => {
    const copy = 'file:///cache/ImagePicker/9.jpeg';
    for (const broken of [false, true]) {
      files.set(copy, 'original');
      Object.assign(at, { broken, picked: { uri: copy, width: 4000, height: 3000 } });
      await takeOwnPhoto(db, 'library').catch(() => {});
      expect([...files.keys()]).not.toContain(copy);
    }
  });

  it('is gone from the phone once removed', async () => {
    await takeOwnPhoto(db, 'library');
    removeOwnPhoto(db);
    expect([ownPhoto(db), kept()]).toEqual([null, []]);
    removeOwnPhoto(db); // nothing left to remove
  });

  it('is not offered when its file is missing, or in a browser', async () => {
    const uri = await takeOwnPhoto(db, 'library');
    at.os = 'web';
    expect(ownPhoto(db)).toBeNull();
    at.os = 'android';
    files.delete(uri!);
    expect(ownPhoto(db)).toBeNull();
  });
});

it('is left out of Android’s own backup, by the name its folder has', () => {
  expect(app.expo.plugins).toContain('./plugins/withoutPhotoBackup');
  expect(readFileSync('plugins/withoutPhotoBackup.js', 'utf8')).toContain(`<exclude domain="file" path="${OWN_PHOTO_FOLDER}/" />`);
});

it('erasing the phone’s data deletes the photo and the receipts too', async () => {
  await takeOwnPhoto(db, 'library');
  await processReceipt('content://photos/3', 100, 100);
  expect(kept()).toHaveLength(2);
  erasePhone(db);
  expect([ownPhoto(db), kept()]).toEqual([null, []]);
  erasePhone(db); // with no photos at all
  at.os = 'web';
  erasePhone(db);
});
