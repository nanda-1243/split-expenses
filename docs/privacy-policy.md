# Hisaab Privacy Policy

_Last updated: 31 December 2026_

Hisaab is a free expense tracker and bill splitter. It's built so that **your financial data stays on your phone**. There are no ads, no analytics and no tracking, and we don't sell or share data with anyone.

This policy covers the Hisaab Android app (`app.maarugang.mobile`).

## 1. What Hisaab stores, and where

Everything you enter is stored **on your phone**, and Hisaab sends it nowhere except in the cases in §4:
- expenses and incomes;
- groups and the people in them (names, and optionally phone, email or UPI ID that *you* type);
- settle-ups and balances;
- categories, budgets, recurring bills, rules and receipt photos;
- a photo for the background of pictures you share, if you add one. Hisaab keeps a smaller copy without the place it was taken. The copy is never uploaded, synced or exported. It's deleted when you change or remove it;
- group chat messages and expense comments, plus who you've blocked and what you've reported;
- your app settings.

Hisaab has no account by default and no server of its own for this data.

**Android's own backup.** If it's on, Android keeps a copy of the app's data with your Google account, and copies it when you move to a new phone, so that your expenses come back there. You turn it on or off in Android's settings. These are left out of it: the photo for pictures you share, payment notifications and bank messages that Hisaab hasn't read yet, and the log (§5). The words of notifications and messages aren't in it either, because Hisaab doesn't keep them (§2, §2a).

## 2. Payment notifications (Android, optional)

If you turn on **Auto-capture payments** and grant Android's *Notification access*, Hisaab reads notifications from a fixed list of payment, bank and SMS apps: Google Pay, PhonePe, Paytm, BHIM, Amazon Pay, CRED, SBI YONO, HDFC Bank, ICICI iMobile, Axis Mobile, Kotak, Google Messages and Samsung Messages.

- From those apps, only notifications that mention a rupee amount are read, so personal messages are never stored. Notifications from every other app are ignored.
- They're read **on your phone**. What Hisaab reads from one becomes a draft in the Bills inbox: the amount, the date and time, who was paid (a name or a UPI ID), the payment's reference number, the last digits of your account and the app it came from. You review each draft before it becomes an expense.
- The words of a notification are **not kept**. One that comes while Hisaab is closed waits in the app's own storage until Hisaab runs again, and is deleted there once it has been read.
- The words are **never uploaded, synced or exported**, and aren't in Android's own backup.
- You can turn this off at any time in Android settings → Notification access.

## 2a. Bank SMS (Android, Google Play version, optional)

If you open **Bank SMS** and allow Android's *SMS* permission, Hisaab reads text messages to find bank and UPI transactions:

- Only messages from bank and payment sender IDs (such as AX-HDFCBK) that mention a rupee amount and a debit or credit are read. **OTPs, personal messages and messages from phone numbers are ignored and never stored.**
- New messages are read as they arrive. Messages already on your phone are read only when you tap *Find older payments*, and only as far back as you choose there: 90 days, 6 months or 1 year.
- They're read **on your phone**. What Hisaab reads from one becomes a draft in the Bills inbox: the amount, the date and time, who was paid (a name or a UPI ID), the payment's reference number, the last digits of your account and the sender ID. You review each draft before it becomes an expense.
- Drafts are compared, on your phone, with the expenses, incomes and payments already in Hisaab, to suggest the one a message is about. Nothing is linked until you tap.
- The words of a message are **not kept**. One that comes while Hisaab is closed waits in the app's own storage until Hisaab runs again, and is deleted there once it has been read. Your messaging app still has the message.
- The words are **never uploaded, synced or exported**, and aren't in Android's own backup.
- You can turn this off at any time in Android settings → Apps → Hisaab → Permissions → SMS.

## 3. Things you share or import (optional)

Bank SMS you paste, CSV files you import, and text you share to Hisaab from other apps (such as order emails and receipts) are all read **on your phone** to create drafts or expenses. Nothing in them is sent anywhere, and the words of messages and mails aren't kept.

## 4. When data leaves your phone

Only in these cases, and only when you use the feature:

| Feature | What is sent | To whom |
|---|---|---|
| **Exchange rates.** Used when you record an amount in another currency. | The currency codes and the date. No amounts, names or personal data. | `api.frankfurter.app`, a free public service run on data published by the European Central Bank |
| **Sync & shared groups.** Off unless you sign in under *Account & sync*. | Your email address, used for sign-in. Then your groups, people, expenses, settle-ups, categories, incomes, rules, recurring bills, budgets, activity history, receipt photos and group chat messages. Group data, including chat messages and expense comments, is visible to members of that group. A deleted message keeps no text on the server. While a chat is open, the app keeps a live connection to the same service to hear about new messages. Raw notification and SMS text is **never** synced. | The Supabase project that runs that build's sync service, operated by the Hisaab developer, who can technically access the data stored there. Other people see only the groups they share with you. Data is encrypted in transit (HTTPS). |
| **Instant notifications.** Only while you're signed in to sync, in builds that have them. | A device token that lets our server reach this phone, kept with your account until you sign out, delete the account or uninstall. When someone changes a shared group, an **empty** "sync now" message is sent to the other members' phones: no names, amounts or text. | The Supabase project above, and Google (Firebase Cloud Messaging), which delivers the message |
| **Reporting a chat message.** Only when you tap *Report*, and only with sync on. | The message id, its group, your account id, the reason and any note you add | The Hisaab developer, through the same Supabase project. Other members can't see reports. |
| **Sharing and exporting.** Exports, statements, reminders, logs, and a group's costs as a picture (with your photo in it, if you chose one). | Whatever you choose to share | Whoever you share it with, through Android's share sheet |
| **Email or UPI apps you open from Hisaab** (e.g. *Pay via UPI*). | The payee, amount and note you see before confirming | The app you pick |

Hisaab includes **no** advertising, analytics or crash-reporting SDKs.

Chat follows the [chat rules](chat-rules.md). Blocking someone only hides their messages on your phone, and nothing is sent to anyone.

## 5. Crash and diagnostic logs

To help fix problems, Hisaab keeps a small log of app events and errors **on your phone**. If the app crashes, it also saves a crash report to your phone's *Downloads/Hisaab* folder. These logs are **never sent automatically**, and Android's own backup leaves the log out. They leave your phone only if you share them yourself (*Settings → Diagnostics → Share logs*).

## 6. Permissions

| Permission | Why |
|---|---|
| Internet | Exchange rates and optional sync |
| Camera | Only when you take a photo in Hisaab: of a receipt, or for the background of a picture you share |
| Notifications | Reminders for bills, budgets and settle-ups that you turn on, and friends' changes and messages in groups you share |
| Biometrics | Only if you turn on *App lock* |
| Notification access | Only for Auto-capture (§2), and only if you grant it |
| SMS (read and receive) | Only for Bank SMS (§2a), only in the Google Play version, and only if you allow it |
| Run at startup / background work | So scheduled reminders and recurring bills keep working after a restart |

## 7. Deleting your data

- **On your phone:** *Settings → Privacy & security → Erase all data on this phone*, or uninstall the app.
- **If you used sync:** signing out keeps your synced data on the server. To delete it, use *Settings → Account & sync → Delete account…*. It takes effect straight away. If you no longer have the app, contact us at the address below and we'll do it within 30 days. Bills in groups that friends have joined stay for them, showing you by name only. Details: [Delete your Hisaab account](delete-account.md).

## 8. Children

Hisaab is meant for adults managing their own money. It isn't directed at children under 13 and doesn't knowingly collect their data.

## 9. Changes

If this policy changes, the new version is published at this address and the date at the top is updated. Significant changes are also mentioned in the app's release notes.

## 10. Contact

Questions or deletion requests: **nandagopal1000gb@gmail.com**
