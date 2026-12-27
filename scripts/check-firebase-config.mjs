/**
 * Run by CI before a build with push: is GOOGLE_SERVICES_JSON the app's google-services.json, and not
 * the service account (a private key, which must never be bundled)? Never prints the contents.
 */
import { readFileSync } from 'node:fs';

const PACKAGE = 'app.maarugang.mobile';

export function firebaseConfigProblem(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return 'GOOGLE_SERVICES_JSON is not JSON. Paste the whole google-services.json file';
  }
  if (j.private_key || j.type === 'service_account')
    return 'GOOGLE_SERVICES_JSON holds the SECRET service account. It belongs in Supabase (FCM_SERVICE_ACCOUNT). Put google-services.json here, and create a new service-account key';
  const packages = (j.client ?? []).map((c) => c.client_info?.android_client_info?.package_name);
  return packages.includes(PACKAGE) ? null : `GOOGLE_SERVICES_JSON has no Android app ${PACKAGE}`;
}

if (process.argv[1]?.endsWith('check-firebase-config.mjs')) {
  const problem = firebaseConfigProblem(readFileSync(process.argv[2], 'utf8'));
  if (problem) {
    console.error(`::error::${problem}`);
    process.exit(1);
  }
  console.log('Firebase settings look right.');
}
