/** The real Edge Function, with Supabase and Google played by a fake fetch. */
import { generateKeyPairSync, verify } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { firebaseConfigProblem } from '../scripts/check-firebase-config.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env: Record<string, string> = {
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'hisaab-x', client_email: 'push@x.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
};
const G = '22222222-0000-7000-8000-000000000001';
let handler: (req: Request) => Promise<Response>;
let calls: { url: string; method: string; headers: Record<string, string>; body: string }[] = [];
const tokens = ['phone-asha', 'phone-ravi-old'];

beforeAll(async () => {
  (globalThis as Record<string, unknown>).Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => (handler = h) };
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const headers = init.headers as Record<string, string>;
    calls.push({ url, method: init.method ?? 'GET', headers, body: String(init.body ?? '') });
    const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.endsWith('/auth/v1/user')) return headers.authorization === 'Bearer good' ? ok({ id: 'sender-1' }) : ok({}, 401);
    if (url.endsWith('/rpc/push_targets')) return ok(tokens);
    if (url.includes('oauth2.googleapis.com')) return ok({ access_token: 'google', expires_in: 3600 });
    if (url.includes('fcm.googleapis.com')) return String(init.body).includes('phone-ravi-old') ? ok({ error: { status: 'NOT_FOUND', details: 'UNREGISTERED' } }, 404) : ok({ name: 'sent' });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  await import('../supabase/functions/notify/index');
});
beforeEach(() => void (calls = []));
const post = (body: unknown, auth = 'Bearer good') => handler(new Request('https://x/notify', { method: 'POST', headers: { authorization: auth }, body: JSON.stringify(body) }));

describe('notify edge function', () => {
  it('wakes the other phones with an empty message and forgets dead ones', async () => {
    const res = await post({ groups: [G, 'not-a-uuid'] });
    expect([res.status, await res.json()]).toEqual([200, { sent: 1 }]);
    const targets = calls.find((c) => c.url.endsWith('push_targets'))!;
    expect(JSON.parse(targets.body)).toEqual({ sender: 'sender-1', group_ids: [G] });
    const assertion = new URLSearchParams(calls.find((c) => c.url.includes('oauth2'))!.body).get('assertion')!;
    const [head, claims, sig] = assertion.split('.');
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({ iss: 'push@x.iam', aud: 'https://oauth2.googleapis.com/token' });
    const sends = calls.filter((c) => c.url === 'https://fcm.googleapis.com/v1/projects/hisaab-x/messages:send');
    expect(sends).toHaveLength(2);
    // Exactly this and nothing else reaches Google: no group, name or amount.
    expect(JSON.parse(sends[0].body)).toEqual({ message: { token: 'phone-asha', data: { type: 'sync' }, android: { priority: 'HIGH', collapse_key: 'sync', ttl: '86400s' } } });
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual(['https://x.supabase.co/rest/v1/device_tokens?token=eq.phone-ravi-old']);
  });

  it('refuses strangers and nonsense', async () => {
    expect((await post({ groups: [G] }, 'Bearer bad')).status).toBe(401);
    expect(calls.some((c) => c.url.includes('push_targets'))).toBe(false);
    expect(await (await post({ groups: 'all' })).json()).toEqual({ sent: 0 });
    expect((await handler(new Request('https://x/notify'))).status).toBe(405);
  });
});

it('a build never bundles the service account', () => {
  const good = JSON.stringify({ client: [{ client_info: { android_client_info: { package_name: 'app.maarugang.mobile' } } }] });
  expect(firebaseConfigProblem(good)).toBeNull();
  expect(firebaseConfigProblem(env.FCM_SERVICE_ACCOUNT)).toMatch(/SECRET/);
  expect(firebaseConfigProblem('{"client":[]}')).toMatch(/no Android app/);
  expect(firebaseConfigProblem('hello')).toMatch(/not JSON/);
});
