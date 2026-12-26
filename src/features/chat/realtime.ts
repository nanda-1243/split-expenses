/**
 * While a chat is on screen, ask Supabase Realtime to tell us when someone writes in this group
 * and run a normal sync. Purely an optimisation: the sync protocol stays the single source of
 * truth, so a dropped socket only means messages arrive on the next regular sync instead.
 */
import { useEffect } from 'react';
import { getSupabase } from '../../lib/supabase';
import { log } from '../../lib/logger';
import { useAuth } from '../../sync/auth';
import { syncNow } from '../../sync';

export function useChatRealtime(groupId: string) {
  const { user } = useAuth();
  const signedIn = !!user;
  useEffect(() => {
    const client = getSupabase();
    if (!client || !signedIn) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const kick = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void syncNow();
      }, 400); // coalesce bursts (edits, several senders) into one sync
    };
    const channel = client
      .channel(`chat:${groupId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `group_id=eq.${groupId}` }, kick)
      .subscribe((state) => {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') log('warn', 'chat realtime unavailable', state);
      });
    void syncNow(); // catch up on open
    return () => {
      if (timer) clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [groupId, signedIn]);
}
