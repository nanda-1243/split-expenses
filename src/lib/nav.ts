import { router, type Href } from 'expo-router';

/**
 * Close the current screen. When it was opened directly (deep link, notification tap, web URL)
 * there is nothing to go back to: replace it with `fallback` instead of dispatching a GO_BACK
 * no navigator handles.
 */
export function goBack(fallback: Href = '/'): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
