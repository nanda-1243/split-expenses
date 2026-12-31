// Expo config plugin: Android's own backup (and a move to a new phone) copies an app's files. This
// leaves out the photo behind the shared cost picture (src/features/group/picture/ownPhoto.ts), so
// that it stays on this phone, as the app and the privacy policy say. Everything else is backed up
// as before.
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const LEAVE_OUT = '<exclude domain="file" path="picture-photo/" />';
const HEAD = '<?xml version="1.0" encoding="utf-8"?>\n';
/** The first for Android 12 and later, the second for older phones. */
const RULES = {
  backup_rules: `${HEAD}<data-extraction-rules>\n  <cloud-backup>\n    ${LEAVE_OUT}\n  </cloud-backup>\n  <device-transfer>\n    ${LEAVE_OUT}\n  </device-transfer>\n</data-extraction-rules>\n`,
  backup_rules_old: `${HEAD}<full-backup-content>\n  ${LEAVE_OUT}\n</full-backup-content>\n`,
};

module.exports = function withoutPhotoBackup(config) {
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) throw new Error('withoutPhotoBackup: no application found in AndroidManifest.xml');
    for (const [name, rules] of [['android:dataExtractionRules', 'backup_rules'], ['android:fullBackupContent', 'backup_rules_old']]) {
      const had = app.$[name];
      if (had && had !== `@xml/${rules}`) throw new Error(`withoutPhotoBackup: ${name} is already ${had}; put both sets of rules in one file`);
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
