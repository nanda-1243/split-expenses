import { router, usePathname, useRootNavigationState } from 'expo-router';
import { useEffect, useRef } from 'react';
import { getDb } from '../../db/client';
import { needsOnboarding } from './gate';

/**
 * On a brand-new install, send the user to /onboarding once the database is open and the root
 * navigator is mounted. Only from the app's start screen: a deep link (an invite, a notification
 * tap) is honoured as-is and onboarding is offered on a later launch instead.
 */
export function useOnboardingRedirect(dbReady: boolean): void {
  const nav = useRootNavigationState();
  const pathname = usePathname();
  const checked = useRef(false);
  useEffect(() => {
    if (!dbReady || !nav?.key || checked.current) return;
    checked.current = true;
    if (pathname !== '/') return;
    if (needsOnboarding(getDb().db)) router.replace('/onboarding');
  }, [dbReady, nav?.key, pathname]);
}
