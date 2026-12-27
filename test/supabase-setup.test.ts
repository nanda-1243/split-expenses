import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildSetup } from '../scripts/build-supabase-setup.mjs';
import { syncConfigProblem } from '../scripts/check-sync-config.mjs';

it('supabase/setup.sql matches the migrations (run: node scripts/build-supabase-setup.mjs)', () => {
  expect(readFileSync(join(__dirname, '..', 'supabase', 'setup.sql'), 'utf8') === buildSetup()).toBe(true);
});

it('a build never bundles a secret Supabase key', () => {
  const url = 'https://abcdefghijklmnop.supabase.co';
  const jwt = (role: string) => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;
  expect(syncConfigProblem(url, jwt('anon'))).toBeNull();
  expect(syncConfigProblem(url, 'sb_publishable_abc')).toBeNull();
  expect(syncConfigProblem(url, jwt('service_role'))).toMatch(/SECRET/);
  expect(syncConfigProblem(url, 'sb_secret_abc')).toMatch(/SECRET/);
  expect(syncConfigProblem(url, 'a database password')).toMatch(/not a Supabase key/);
  expect(syncConfigProblem('https://supabase.com/dashboard/project/x', jwt('anon'))).toMatch(/should look like/);
  expect(syncConfigProblem(url, '')).toMatch(/both/);
});
