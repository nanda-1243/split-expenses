/**
 * Hisaab's public web pages. They are written in docs/ (one .md file each) and published from the public
 * repository nanda-1243/hisaab, because this one doesn't have to be public. How to update them:
 * docs/08-android-release.md, "Public pages".
 */
const page = (name: string) => `https://nanda-1243.github.io/hisaab/${name}.html`;

/** Google Play wants this one inside the app too, not only on the store page. */
export const PRIVACY_POLICY_URL = page('privacy-policy');
export const USER_GUIDE_URL = page('user-guide');
/** The full chat rules (Play user-generated-content policy). */
export const CHAT_RULES_URL = page('chat-rules');
