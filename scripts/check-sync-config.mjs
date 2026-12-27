/**
 * Run by CI before building with sync on: catches a wrong or, worse, a SECRET Supabase key before it
 * is bundled into a public app. Never prints the values.
 */
export function syncConfigProblem(url, key) {
  if (!url || !key) return 'set both EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, or neither';
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url.trim())) return 'EXPO_PUBLIC_SUPABASE_URL should look like https://<ref>.supabase.co';
  const k = key.trim();
  if (k.startsWith('sb_publishable_')) return null;
  if (k.startsWith('sb_secret_')) return 'EXPO_PUBLIC_SUPABASE_ANON_KEY holds a SECRET key. Use the publishable key, and rotate the secret one';
  let role;
  try {
    role = JSON.parse(Buffer.from(k.split('.')[1], 'base64url').toString()).role;
  } catch {
    return 'EXPO_PUBLIC_SUPABASE_ANON_KEY is not a Supabase key';
  }
  if (role === 'anon') return null;
  return role === 'service_role'
    ? 'EXPO_PUBLIC_SUPABASE_ANON_KEY holds the SECRET service_role key. Use the anon key, and rotate the secret one'
    : 'EXPO_PUBLIC_SUPABASE_ANON_KEY is not the anon key';
}

if (process.argv[1]?.endsWith('check-sync-config.mjs')) {
  const problem = syncConfigProblem(process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
  if (problem) {
    console.error(`::error::${problem}`);
    process.exit(1);
  }
  console.log('Sync settings look right.');
}
