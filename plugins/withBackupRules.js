// Expo config plugin: Android's own backup (and a move to a new phone) copies an app's files. This
// leaves out what the app and the privacy policy say stays on this phone. Everything else is backed
// up as before: people without an account have no other copy. The database holds no words of any
// message (src/db/open.ts, docs/09-data-capture.md §5), so it stays in.
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const LEAVE_OUT = [
  // The photo behind the shared cost picture (src/features/group/picture/ownPhoto.ts).
  '<exclude domain="file" path="picture-photo/" />',
  // Bank messages and payment notifications that wait for the app to open (SmsStore.kt, CaptureStore.kt).
  '<exclude domain="sharedpref" path="hisaab_sms_capture.xml" />',
  '<exclude domain="sharedpref" path="hisaab_notification_capture.xml" />',
  // The log of app events and errors (CrashLog.kt).
  '<exclude domain="file" path="logs/" />',
];
const HEAD = '<?xml version="1.0" encoding="utf-8"?>\n';
const list = (indent) => LEAVE_OUT.map((x) => `${indent}${x}\n`).join('');
/** The first for Android 12 and later, the second for older phones. */
const RULES = {
  backup_rules: `${HEAD}<data-extraction-rules>\n  <cloud-backup>\n${list('    ')}  </cloud-backup>\n  <device-transfer>\n${list('    ')}  </device-transfer>\n</data-extraction-rules>\n`,
  backup_rules_old: `${HEAD}<full-backup-content>\n${list('  ')}</full-backup-content>\n`,
};

module.exports = function withBackupRules(config) {
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) throw new Error('withBackupRules: no application found in AndroidManifest.xml');
    for (const [name, rules] of [['android:dataExtractionRules', 'backup_rules'], ['android:fullBackupContent', 'backup_rules_old']]) {
      const had = app.$[name];
      if (had && had !== `@xml/${rules}`) throw new Error(`withBackupRules: ${name} is already ${had}; put both sets of rules in one file`);
      app.$[name] = `@xml/${rules}`;
    }
    return cfg;
  });
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, xml] of Object.entries(RULES)) fs.writeFileSync(path.join(dir, `${name}.xml`), xml);
      return cfg;
    },
  ]);
};
module.exports.LEAVE_OUT = LEAVE_OUT;
module.exports.RULES = RULES;
