/**
 * Apps whose payment notifications Hisaab reads (Android only, after the user grants
 * Notification access). Keep in sync with ALLOWED_PACKAGES in
 * modules/notification-capture/android/.../PaymentNotificationListener.kt.
 */
export interface SupportedApp {
  pkg: string;
  name: string;
  kind: 'upi' | 'bank' | 'sms';
}

export const SUPPORTED_APPS: readonly SupportedApp[] = [
  { pkg: 'com.google.android.apps.nbu.paisa.user', name: 'Google Pay', kind: 'upi' },
  { pkg: 'com.phonepe.app', name: 'PhonePe', kind: 'upi' },
  { pkg: 'net.one97.paytm', name: 'Paytm', kind: 'upi' },
  { pkg: 'in.org.npci.upiapp', name: 'BHIM', kind: 'upi' },
  { pkg: 'in.amazon.mShop.android.shopping', name: 'Amazon Pay', kind: 'upi' },
  { pkg: 'com.dreamplug.androidapp', name: 'CRED', kind: 'upi' },
  { pkg: 'com.sbi.lotusintouch', name: 'SBI YONO', kind: 'bank' },
  { pkg: 'com.snapwork.hdfc', name: 'HDFC Bank', kind: 'bank' },
  { pkg: 'com.csam.icici.bank.imobile', name: 'ICICI iMobile', kind: 'bank' },
  { pkg: 'com.axis.mobile', name: 'Axis Mobile', kind: 'bank' },
  { pkg: 'com.msf.kbank.mobile', name: 'Kotak', kind: 'bank' },
  { pkg: 'com.google.android.apps.messaging', name: 'Google Messages (bank SMS)', kind: 'sms' },
  { pkg: 'com.samsung.android.messaging', name: 'Samsung Messages (bank SMS)', kind: 'sms' },
];

const BY_PKG = new Map(SUPPORTED_APPS.map((a) => [a.pkg, a]));

export function appFor(pkg: string): SupportedApp | undefined {
  return BY_PKG.get(pkg);
}
