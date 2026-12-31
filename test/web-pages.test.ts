import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import * as pages from '../src/lib/webPages';

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : [`${dir}/${f.name}`]));

it('every public page the app opens is written in docs/ and published by the page script', () => {
  const script = read('scripts/build-public-pages.py');
  expect(Object.values(pages).length).toBe(3);
  for (const url of Object.values(pages)) {
    const name = /^https:\/\/nanda-1243\.github\.io\/hisaab\/([a-z-]+)\.html$/.exec(url)?.[1];
    expect(existsSync(join(root, `docs/${name}.md`))).toBe(true);
    expect(script.includes(`'${name}':`)).toBe(true);
  }
});

it('settings opens the privacy policy: Google Play wants it inside the app', () => {
  expect(read('src/app/settings.tsx').includes('Linking.openURL(PRIVACY_POLICY_URL)')).toBe(true);
});

it('nothing links to pages of this repository: they stop opening when it is private', () => {
  const texts = [...files('src'), ...files('docs')].filter((f) => /\.(tsx?|md)$/.test(f));
  expect([...texts, 'README.md', 'NEXT_STEPS.md'].filter((f) => /split-expenses\/(blob|raw|tree)\//.test(read(f)))).toEqual([]);
});
