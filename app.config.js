// Dynamic layer over app.json. Only the Android versionCode is dynamic: CI sets
// APP_VERSION_CODE (100 + GitHub run number) so every build Google Play receives has a higher
// code than the last. Locally it falls back to app.json's value.
//
// Push (docs/12-push-setup.md): GOOGLE_SERVICES_FILE points at Firebase's google-services.json. Without
// it the app has no push and friends' changes arrive with the background sync instead.
const googleServicesFile = process.env.GOOGLE_SERVICES_FILE || undefined;

module.exports = ({ config }) => ({
  ...config,
  extra: { ...config.extra, push: !!googleServicesFile },
  android: {
    ...config.android,
    ...(googleServicesFile ? { googleServicesFile } : {}),
    versionCode: Number(process.env.APP_VERSION_CODE) || config.android?.versionCode || 1,
  },
});
