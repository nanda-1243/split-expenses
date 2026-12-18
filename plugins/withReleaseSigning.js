/**
 * Expo config plugin: sign Android release builds with the Play upload key when one is provided.
 *
 * Reads four Gradle properties (or environment variables of the same name):
 *   HISAAB_UPLOAD_STORE_FILE      absolute path to the upload keystore (.jks)
 *   HISAAB_UPLOAD_STORE_PASSWORD  keystore password
 *   HISAAB_UPLOAD_KEY_ALIAS       key alias inside the keystore
 *   HISAAB_UPLOAD_KEY_PASSWORD    key password
 *
 * When HISAAB_UPLOAD_STORE_FILE is absent (forks, local builds, PRs) nothing changes: release
 * builds keep the template's debug signing, so they still build and install for testing.
 * Idempotent: re-running prebuild doesn't duplicate the block.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// @hisaab release-signing';

const SIGNING = `
${MARKER}
def hisaabProp = { String name -> project.findProperty(name) ?: System.getenv(name) }
def hisaabUploadStore = hisaabProp('HISAAB_UPLOAD_STORE_FILE')
android {
    signingConfigs {
        if (hisaabUploadStore) {
            hisaabUpload {
                storeFile file(hisaabUploadStore)
                storePassword hisaabProp('HISAAB_UPLOAD_STORE_PASSWORD')
                keyAlias hisaabProp('HISAAB_UPLOAD_KEY_ALIAS')
                keyPassword hisaabProp('HISAAB_UPLOAD_KEY_PASSWORD')
            }
        }
    }
    buildTypes {
        release {
            if (hisaabUploadStore) {
                signingConfig signingConfigs.hisaabUpload
            }
        }
    }
}
`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning: expected a Groovy app/build.gradle');
    }
    if (!cfg.modResults.contents.includes(MARKER)) {
      // Appended after the template's android { } block, so this release signingConfig wins.
      cfg.modResults.contents = `${cfg.modResults.contents.trimEnd()}\n${SIGNING}`;
    }
    return cfg;
  });
};
