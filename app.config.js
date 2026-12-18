// Dynamic layer over app.json. Only the Android versionCode is dynamic: CI sets
// APP_VERSION_CODE (100 + GitHub run number) so every build Google Play receives has a higher
// code than the last. Locally it falls back to app.json's value.
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    versionCode: Number(process.env.APP_VERSION_CODE) || config.android?.versionCode || 1,
  },
});
