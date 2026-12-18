#!/usr/bin/env node
// Include or exclude the Android capture modules (notification + bank SMS) from native builds.
//
//   node scripts/autocapture-variant.mjs off           # default/standard APK: installs anywhere
//   node scripts/autocapture-variant.mjs on            # Play build: notification listener + SMS
//   node scripts/autocapture-variant.mjs on --no-sms   # Play build without SMS (ship notification
//                                                      # capture while the SMS declaration is pending)
//
// Why a switch: Google Play Protect (enhanced fraud protection, e.g. in India) blocks installing
// sideloaded apps that declare BIND_NOTIFICATION_LISTENER_SERVICE or READ_SMS/RECEIVE_SMS, and
// Google Play only accepts SMS permissions after its declaration is approved. The standard APK
// leaves both modules out (Expo autolinking's exclude list); the app detects their absence at
// runtime. Run `npx expo prebuild --clean` after switching.
import { readFileSync, writeFileSync } from 'node:fs';

const NOTIFICATIONS = 'notification-capture';
const SMS = 'sms-capture';
const mode = process.argv[2];
const noSms = process.argv.includes('--no-sms');
if (mode !== 'on' && mode !== 'off') {
  console.error('usage: autocapture-variant.mjs on|off [--no-sms]');
  process.exit(2);
}
const path = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(readFileSync(path, 'utf8'));
pkg.expo ??= {};
pkg.expo.autolinking ??= {};
const exclude = new Set(pkg.expo.autolinking.exclude ?? []);
if (mode === 'on') {
  exclude.delete(NOTIFICATIONS);
  if (noSms) exclude.add(SMS);
  else exclude.delete(SMS);
} else {
  exclude.add(NOTIFICATIONS);
  exclude.add(SMS);
}
if (exclude.size) pkg.expo.autolinking.exclude = [...exclude].sort();
else delete pkg.expo.autolinking.exclude;
if (!Object.keys(pkg.expo.autolinking).length) delete pkg.expo.autolinking;
if (!Object.keys(pkg.expo).length) delete pkg.expo;
writeFileSync(path, JSON.stringify(pkg, null, 2) + '\n');
const sms = mode === 'on' && !noSms;
console.log(`capture modules: notifications ${mode === 'on' ? 'included' : 'excluded'}, SMS ${sms ? 'included' : 'excluded'}`);
