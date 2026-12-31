# Android permissions

## Where this list comes from
- **Verified:** read from the generated `android/app/src/main/AndroidManifest.xml` (from `expo prebuild`) and from the manifests shipped by each linked library in `node_modules/*/android/src/main/AndroidManifest.xml` and `modules/*/android/...`.
- **Expected:** added at Gradle manifest-merge time by transitive Android libraries (WorkManager, Firebase messaging). These can't be seen without a Gradle build.
- **Authoritative:** every CI release attaches `permissions-standard.txt` and `permissions-play.txt`, the output of `aapt2 dump permissions` on the built APKs. Check those before filling in Play forms.

| Permission | From | Variant | Why Hisaab needs it |
|---|---|---|---|
| `INTERNET` | app, expo-file-system | both | Exchange rates; optional sync |
| `CAMERA` | expo-image-picker | both | Photograph a receipt, or take a photo for the background of a shared picture; asked only when you tap *Take photo* |
| `POST_NOTIFICATIONS` | expo-notifications | both | Bill, budget and settle-up reminders the user turns on (Android 13+ asks at that moment) |
| `RECEIVE_BOOT_COMPLETED` | expo-notifications, expo-task-manager | both | Re-schedule reminders and the daily background task after a reboot |
| `USE_BIOMETRIC`, `USE_FINGERPRINT` | expo-local-authentication | both | Optional app lock |
| `VIBRATE` | expo-haptics | both | Light haptic feedback |
| `DETECT_SCREEN_CAPTURE` | expo-screen-capture | both | "Hide in recent apps / block screenshots" privacy option (normal permission) |
| `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `FOREGROUND_SERVICE` | WorkManager (via expo-background-task) | both | *Expected*: WorkManager's own scheduling. Confirm in `permissions-*.txt` |
| `com.google.android.c2dm.permission.RECEIVE` | Firebase messaging (via expo-notifications) | both | *Expected*: push delivery capability. Hisaab sends no push notifications today; confirm in `permissions-*.txt` |
| **Notification listener service** (`BIND_NOTIFICATION_LISTENER_SERVICE`, declared on `PaymentNotificationListener`) | `modules/notification-capture` | **play / autocapture only** | Auto-capture of payment notifications. It's a service binding rather than a runtime permission: the user enables it in Android *Settings → Notification access* |
| `READ_SMS` | `modules/sms-capture` | **play / autocapture only** (not with `PLAY_INCLUDE_SMS=false`) | Reads bank/UPI transaction SMS already on the phone, only when the user taps *Find older payments*, for the period they choose (90 days, 6 months or at most 1 year). Runtime permission, asked on the *Bank SMS* screen after the disclosure |
| `RECEIVE_SMS` (+ `SmsReceiver`, protected by `BROADCAST_SMS`) | `modules/sms-capture` | **play / autocapture only** (not with `PLAY_INCLUDE_SMS=false`) | New bank/UPI transaction SMS become Bills inbox drafts as they arrive. Runtime permission, asked together with `READ_SMS` |

### Removed on purpose (`app.json` → `android.blockedPermissions`)
`RECORD_AUDIO` (expo-image-picker's video support, unused), `SYSTEM_ALERT_WINDOW` (template default, unused), `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO` and `READ_MEDIA_AUDIO`.

They aren't needed because:
- the gallery uses Android's photo picker, which needs no permission;
- crash reports are written to Downloads through MediaStore, which needs no permission on Android 10+;
- Play's photo/video-permissions policy would otherwise require a declaration.

## Notification access: Play policy and disclosure

Notification access is not one of Play's *restricted permissions* (unlike SMS or Call Log), so there's no declaration form. Play's *User Data* policy still requires:
1. A **prominent in-app disclosure** before the user is sent to the system toggle.
2. A privacy policy that describes the use (`docs/privacy-policy.md` §2).
3. Accurate Data safety answers (`docs/play/data-safety.md`: content isn't collected).

The in-app disclosure is *Settings → Auto-capture payments* (`src/app/autocapture.tsx`). It's shown before the *Turn on* button opens Android settings:

> When you pay with Google Pay, PhonePe or your bank app, or your bank sends an SMS, Hisaab can pick up the payment notification and put it in your Bills inbox. You review each one before it's added.
>
> From these apps, only notifications that mention a rupee amount are kept, so personal messages are never stored. Payment requests, offers, OTPs and failed payments are skipped.
>
> • Notifications are read on this phone and never uploaded. Hisaab has no server for this.
> • Hisaab keeps what it reads from one: the amount, the date, who was paid and the payment's number. Its words are not kept, so they're never synced, exported or in Android's own backup.
> • Nothing is added to your expenses until you tap Add.

If a reviewer asks: the listener service only reads notifications from the allowlisted packages listed on that screen, plus `modules/notification-capture/.../PaymentNotificationListener.kt`.

## SMS access: Play declaration and disclosure

`READ_SMS` and `RECEIVE_SMS` are **restricted**: Play accepts them only after the *Permissions declaration form* is approved (*Policy → App content → Sensitive permissions*) under the **"SMS-based money management"** exception. The form answers, the demo-video script and the safe ship order (`PLAY_INCLUDE_SMS=false` first) are in [docs/08-android-release.md §8a](../08-android-release.md).

What the code does (`modules/sms-capture`, `src/features/smscapture`):
- **Gate 1, on the phone in Kotlin** (`SmsFilter.kt`): the sender must be an alphanumeric DLT header (e.g. `AX-HDFCBK`, `VM-SBIUPI`), never a phone number; the body must mention a rupee amount and a debit/credit word, and must not be an OTP. Everything else is dropped before it's stored.
- **Gate 2, in JS** (`filter.ts` + the SMS parser): the same checks again, then only completed transactions become drafts (offers, mandates, requests and failed payments are dropped).
- Queue: at most 300 pending messages in private SharedPreferences, emptied when the app reads them and left out of Android's own backup (`plugins/withBackupRules.js`). No network use.
- The words of a message are never put in the database: a draft has only what was read from it ([09-data-capture.md](../09-data-capture.md), *Privacy summary*).
- Nothing becomes an expense until the user taps *Add* in the Bills inbox.

The in-app disclosure is *Settings → Bank SMS* (`src/app/sms-capture.tsx`). It's shown before the *Allow SMS access* button triggers Android's prompt:

> Your bank texts you for every UPI payment, card swipe, transfer and salary credit. Hisaab can turn those messages into entries in your Bills inbox, so you don't have to type them in.
>
> • Only transaction messages from banks and payment services: sender IDs like AX-HDFCBK or VM-SBIUPI that mention a rupee amount and a debit or credit.
> • New messages as they arrive. Older ones, up to a year back, only when you ask for them.
> • OTPs, personal messages and messages from people's phone numbers are ignored and never stored.
> • Everything is read on this phone. Nothing is uploaded; Hisaab has no server for this.
> • Hisaab keeps what it reads from a message: the amount, the date, who was paid, the payment's number and the last digits of your account. Its words are not kept, so they're never synced, exported or in Android's own backup.
> • Nothing becomes an expense until you tap Add in the Bills inbox.
> • You can turn this off at any time in Android settings → Apps → Hisaab → Permissions → SMS.
