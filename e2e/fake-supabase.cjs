// A tiny stand-in for Supabase, for e2e/sync-flow.cjs only: email-code sign-in (the code is always
// 12345678), RPCs run in a REAL local Postgres with the real migrations and RLS, and in-memory Storage.
const http = require('http');
const { randomUUID } = require('crypto');
const { Pool } = require('pg');

exports.CODE = '12345678';
exports.startFakeSupabase = async ({ port, database }) => {
  const pool = new Pool({ host: '/var/run/postgresql', database, user: process.env.PGUSER || require('os').userInfo().username });
  const users = new Map(); // email -> id
  const tokens = new Map(); // access token -> { id, email }
  const files = new Map(); // storage path -> bytes
  const session = (u) => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp, jti: randomUUID() })}.x`;
    tokens.set(access_token, u);
    return { access_token, refresh_token: randomUUID(), token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { ...u, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } };
  };
  async function asUser(uid, sql, args) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE authenticated');
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
      const r = await c.query(sql, args);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
  const server = http.createServer(async (req, res) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*', 'cross-origin-resource-policy': 'cross-origin', 'content-type': 'application/json' };
    const send = (code, body) => { res.writeHead(code, headers); res.end(body === undefined ? '' : JSON.stringify(body)); };
    if (req.method === 'OPTIONS') return send(204);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const path = new URL(req.url, 'http://x').pathname;
    const user = tokens.get((req.headers.authorization || '').replace(/^Bearer /, ''));
    try {
      const json = () => (raw.length ? JSON.parse(raw.toString()) : {});
      if (path === '/auth/v1/otp') return send(200, {});
      if (path === '/auth/v1/verify') {
        const { email, token } = json();
        if (token !== exports.CODE) return send(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
        if (!users.has(email)) {
          const id = randomUUID();
          await pool.query('insert into auth.users (id) values ($1)', [id]);
          users.set(email, id);
        }
        return send(200, session({ id: users.get(email), email }));
      }
      if (path === '/auth/v1/logout') return send(204);
      if (!user) return send(401, { message: 'JWT required' });
      if (path === '/auth/v1/user') return send(200, user);
      if (path.startsWith('/rest/v1/rpc/')) {
        const fn = path.slice('/rest/v1/rpc/'.length).replace(/[^a-z_]/g, '');
        const args = Object.entries(json());
        const list = args.map(([k], i) => `${k.replace(/[^a-z_]/g, '')} => $${i + 1}`).join(', ');
        const r = await asUser(user.id, `select to_jsonb(public.${fn}(${list})) as r`, args.map(([, v]) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v)));
        if (fn === 'delete_account') users.delete(user.email);
        return send(200, r.rows[0].r);
      }
      if (path.startsWith('/storage/v1/object/')) {
        if (req.method === 'DELETE') { const { prefixes } = json(); prefixes.forEach((p) => files.delete(p)); return send(200, []); }
        files.set(path.split('/receipts/')[1], raw);
        return send(200, { Key: path });
      }
      return send(404, { message: `not faked: ${path}` });
    } catch (e) {
      return send(400, { message: e.message, code: e.code });
    }
  });
  server.on('upgrade', (_req, socket) => socket.destroy()); // no Realtime: the app must cope (it polls)
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return { pool, users, files, close: async () => { server.closeAllConnections(); server.close(); await pool.end(); } };
};
