/**
 * Supabase client for accounts and sync (M2). Optional by design: when the
 * build has no EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY the
 * app is fully local and getSupabase() returns null.
 *
 * The anon key is public by design (RLS on every table is the security
 * boundary), which is why it may live in an EXPO_PUBLIC_ variable.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import 'react-native-url-polyfill/auto';

let client: SupabaseClient | null | undefined;
let autoRefreshWired = false;

export function supabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey || !/^https?:\/\//.test(url)) return null;
  return { url, anonKey };
}

export const isSyncConfigured = () => supabaseConfig() !== null;

/** The shared client, or null when this build has no backend configured. */
export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const cfg = supabaseConfig();
  client = cfg
    ? createClient(cfg.url, cfg.anonKey, {
        auth: {
          storage: AsyncStorage,
          autoRefreshToken: true,
          persistSession: true,
          // Email-code sign-in only: no magic-link redirects to parse.
          detectSessionInUrl: false,
        },
      })
    : null;
  if (client && !autoRefreshWired && Platform.OS !== 'web') {
    // Supabase's React Native guidance: refresh tokens only while the app is in the
    // foreground, so a backgrounded app never burns battery on timers.
    autoRefreshWired = true;
    const c = client;
    if (AppState.currentState === 'active') c.auth.startAutoRefresh();
    AppState.addEventListener('change', (state) => {
      if (state === 'active') c.auth.startAutoRefresh();
      else c.auth.stopAutoRefresh();
    });
  }
  return client;
}
