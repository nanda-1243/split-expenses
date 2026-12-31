/** Every look is complete: a typeface that isn't embedded would quietly become the phone's own. */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { LOOK_INFO, LOOKS } from '../src/ui/look';

vi.mock('react-native', () => ({ useColorScheme: () => 'light' }));
const { themeFor } = await import('../src/ui/theme');

const app = JSON.parse(readFileSync('app.json', 'utf8')) as { expo: { plugins: (string | [string, { android?: unknown; fonts?: string[] }])[] } };
const embedded = app.expo.plugins.flatMap((p) => (Array.isArray(p) && p[0] === 'expo-font' ? (p[1].fonts ?? []) : []));
const web = readFileSync('src/ui/fonts.web.ts', 'utf8');

describe.each([...LOOKS])('%s', (look) => {
  const t = themeFor(look, false);

  it('has a name and a line of its own', () => {
    expect(LOOK_INFO[look].name && LOOK_INFO[look].line).toBeTruthy();
    expect(LOOKS.filter((l) => LOOK_INFO[l].name === LOOK_INFO[look].name)).toHaveLength(1);
  });

  it('uses only typefaces that come with the app', () => {
    const used = new Set([t.display, t.form.button.face, t.form.nav.fontFamily, ...Object.values(t.face), ...Object.values(t.type).map((v) => v.fontFamily!)]);
    for (const f of used) {
      expect(existsSync(`assets/fonts/${f}.ttf`), f).toBe(true);
      expect(embedded, f).toContain(`./assets/fonts/${f}.ttf`);
      expect(web, f).toContain(`'${f}': require('../../assets/fonts/${f}.ttf')`);
    }
  });

  it('has room for its letters: every line is higher than its type', () => {
    for (const v of Object.values(t.type)) expect(v.lineHeight!).toBeGreaterThan(v.fontSize!);
  });
});
