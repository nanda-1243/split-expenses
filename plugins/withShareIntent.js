// Expo config plugin: lets Android offer Hisaab in the share sheet for text (order emails,
// bank/UPI SMS, receipts). Adds an ACTION_SEND text/* intent filter to the launcher activity.
// Idempotent. The text itself is picked up by modules/share-intent. No permissions needed.
const { withAndroidManifest } = require('expo/config-plugins');

const SEND = 'android.intent.action.SEND';

function isLauncher(activity) {
  return (activity['intent-filter'] ?? []).some(
    (f) =>
      (f.action ?? []).some((a) => a.$['android:name'] === 'android.intent.action.MAIN') &&
      (f.category ?? []).some((c) => c.$['android:name'] === 'android.intent.category.LAUNCHER'),
  );
}

function hasSendFilter(activity) {
  return (activity['intent-filter'] ?? []).some((f) => (f.action ?? []).some((a) => a.$['android:name'] === SEND));
}

module.exports = function withShareIntent(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const activity = app?.activity?.find(isLauncher);
    if (!activity) throw new Error('withShareIntent: no launcher activity found in AndroidManifest.xml');
    if (!hasSendFilter(activity)) {
      activity['intent-filter'] = activity['intent-filter'] ?? [];
      activity['intent-filter'].push({
        action: [{ $: { 'android:name': SEND } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': 'text/*' } }],
      });
    }
    return cfg;
  });
};
