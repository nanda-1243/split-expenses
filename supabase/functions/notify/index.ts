/**
 * Supabase Edge Function `notify`: wakes the other members' phones after someone changed a shared
 * group. Called by the app with the user's own session and { groups: [uuid, ...] }.
 *
 * It sends a SILENT, empty Firebase message ("sync now"): no names, amounts or text. Each phone then
 * syncs and writes its own notification. One file, no imports, so it can be pasted into the dashboard
 * editor (docs/12-push-setup.md).
 *
 * Secret to set: FCM_SERVICE_ACCOUNT = the whole Firebase service-account JSON. The SUPABASE_* values
 * are provided by Supabase.
 */
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void };

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const b64url = (data: string | ArrayBuffer) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cached: { token: string; until: number } | null = null;

/** Google OAuth access token for the service account (cached while this instance lives). */
async function googleToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.until > now + 60) return cached.token;
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }),
  );
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claims}`));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64url(sig)}` }).toString(),
  });
  if (!res.ok) throw new Error(`Google refused the service account (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, until: now + body.expires_in };
  return cached.token;
}

/** 'gone' = the app was uninstalled or the token replaced: forget it. */
async function wake(sa: ServiceAccount, access: string, token: string): Promise<'sent' | 'gone' | 'failed'> {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
    // Data only: with a "notification" part Android would show it itself, without waking the app.
    // The collapse key keeps a phone that was off from getting a pile of identical wake-ups.
    body: JSON.stringify({ message: { token, data: { type: 'sync' }, android: { priority: 'HIGH', collapse_key: 'sync', ttl: '86400s' } } }),
  });
  if (res.ok) return 'sent';
  const text = await res.text();
  if (res.status === 404 || text.includes('UNREGISTERED')) return 'gone';
  console.error('FCM', res.status, text.slice(0, 300));
  return 'failed';
}

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
  return keys.default ?? Object.values(keys)[0] ?? '';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const base = Deno.env.get('SUPABASE_URL') ?? '';
  const service = serviceKey();
  const account = Deno.env.get('FCM_SERVICE_ACCOUNT');
  if (!base || !service || !account) return json(503, { error: 'not configured: set FCM_SERVICE_ACCOUNT' });

  // Who is calling? Ask Supabase Auth rather than trusting anything in the request.
  const who = await fetch(`${base}/auth/v1/user`, { headers: { apikey: service, authorization: req.headers.get('authorization') ?? '' } });
  const sender = who.ok ? ((await who.json()) as { id?: string }).id : undefined;
  if (!sender) return json(401, { error: 'sign in first' });

  let groups: string[];
  try {
    const raw = ((await req.json()) as { groups?: unknown }).groups;
    groups = Array.isArray(raw) ? raw.filter((g): g is string => typeof g === 'string' && UUID.test(g)).slice(0, 50) : [];
  } catch {
    return json(400, { error: 'expected { "groups": [...] }' });
  }
  if (!groups.length) return json(200, { sent: 0 });

  const admin = { apikey: service, 'content-type': 'application/json', ...(service.startsWith('sb_') ? {} : { authorization: `Bearer ${service}` }) };
  const targets = await fetch(`${base}/rest/v1/rpc/push_targets`, { method: 'POST', headers: admin, body: JSON.stringify({ sender, group_ids: groups }) });
  if (!targets.ok) {
    console.error('push_targets', targets.status, (await targets.text()).slice(0, 300));
    return json(500, { error: 'could not look up the members' });
  }
  const tokens = (await targets.json()) as string[];
  if (!tokens.length) return json(200, { sent: 0 });

  try {
    const sa = JSON.parse(account) as ServiceAccount;
    const access = await googleToken(sa);
    const results = await Promise.all(tokens.map((t) => wake(sa, access, t)));
    await Promise.all(
      tokens.filter((_, i) => results[i] === 'gone').map((t) => fetch(`${base}/rest/v1/device_tokens?token=eq.${encodeURIComponent(t)}`, { method: 'DELETE', headers: admin })),
    );
    return json(200, { sent: results.filter((r) => r === 'sent').length });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return json(502, { error: 'push failed' });
  }
});
