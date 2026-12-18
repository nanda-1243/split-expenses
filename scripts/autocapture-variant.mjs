#!/usr/bin/env node
// Include or exclude the Android notification auto-capture module from native builds.
//
//   node scripts/autocapture-variant.mjs off   # default: installs anywhere
//   node scripts/autocapture-variant.mjs on    # adds the NotificationListenerService
//
// Why a switch: Google Play Protect (enhanced fraud protection, e.g. in India) blocks installing
// sideloaded apps that declare BIND_NOTIFICATION_LISTENER_SERVICE. The default APK leaves the
// module out (via Expo autolinking's exclude list); the app detects its absence at runtime.
// Run `npx expo prebuild --clean` after switching.
import { readFileSync, writeFileSync } from 'node:fs';

const MODULE = 'notification-capture';
const mode = process.argv[2];
if (mode !== 'on' && mode !== 'off') {
  console.error('usage: autocapture-variant.mjs on|off');
  process.exit(2);
}
const path = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(readFileSync(path, 'utf8'));
pkg.expo ??= {};
pkg.expo.autolinking ??= {};
const exclude = new Set(pkg.expo.autolinking.exclude ?? []);
if (mode === 'on') exclude.delete(MODULE);
else exclude.add(MODULE);
if (exclude.size) pkg.expo.autolinking.exclude = [...exclude];
else delete pkg.expo.autolinking.exclude;
if (!Object.keys(pkg.expo.autolinking).length) delete pkg.expo.autolinking;
if (!Object.keys(pkg.expo).length) delete pkg.expo;
writeFileSync(path, JSON.stringify(pkg, null, 2) + '\n');
console.log(`auto-capture module ${mode === 'on' ? 'included' : 'excluded'}`);
