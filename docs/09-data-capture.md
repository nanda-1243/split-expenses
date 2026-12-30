# Getting transactions into Hisaab

Typing every expense is what makes people give up on trackers, so Hisaab reads transactions from the places they already appear: bank messages, payment-app notifications and order emails. Every source lands in the same place, the **Bills inbox**. There each item is a *draft* that the user adds as an expense or income (or dismisses) with one tap. Nothing is added to the ledger behind the user's back.

All reading and parsing happens **on the phone**. Raw message, notification and email text never leaves it: it isn't synced, exported or uploaded. Only the expenses the user saves sync, and only if sync is on.

| Source | What the user does | Needs | Available in |
|---|---|---|---|
| [Paste bank SMS](#paste-bank-sms) | Copies messages into the Bills inbox | Nothing | Every build |
| [Bank SMS capture](#bank-sms-capture) | Allows SMS access once; optional 90-day import | `READ_SMS`, `RECEIVE_SMS` | Play build only |
| [Payment-app notifications](#payment-app-notifications) | Turns on Notification access once | Notification listener | Play build (and the `-autocapture` APK) |
| [Share to Hisaab](#share-to-hisaab) | Shares an order email/receipt from another app | Nothing | Android, every build |
| [CSV expense import](#csv-expense-import) | Picks a CSV file in Settings | Nothing | Every build |

Why some sources are Play-only: Google Play Protect refuses to install *sideloaded* apps that ask for SMS or notification access, and Google Play only accepts SMS access after its declaration is approved. See [08-android-release.md §1 and §8a](08-android-release.md).

## Paste bank SMS

*Bills → Inbox → Paste bank SMS.* The user pastes one or many bank/UPI messages; `src/domain/sms.ts` splits them (blank lines or sender headers such as `VM-HDFCBK:`), then reads for each:
- **direction:** whichever of a debit word or a credit word comes first;
- **amount:** the first rupee amount that isn't a balance or limit;
- **merchant:** UPI handle, "to X", "at X", "; X credited" or "Info: X";
- **date** in Indian formats, **UPI reference**, and **account** last 4 digits.

OTPs, mandates ("will be debited"), bill reminders, offers, requests and failed payments are rejected. Code: `src/domain/sms.ts`, `src/db/repo/drafts.ts` (`ingestSmsText`).

## Bank SMS capture

*Settings → Bank SMS* (Play build). After a disclosure, *Allow SMS access* asks Android for `READ_SMS` + `RECEIVE_SMS`.

- **Live capture:** `SmsReceiver` (registered for `SMS_RECEIVED`) receives every incoming SMS and joins multipart messages. It keeps only bank/UPI transactions:
  - the sender is an alphanumeric DLT header (`AX-HDFCBK`, `VM-SBIUPI`, `JD-ICICIT-S`, `HDFCBK`), never a phone number;
  - the body has a rupee amount and debit/credit wording, and isn't an OTP.

  Kept messages wait in a private queue (max 300). The app moves them into the inbox on start, on every return to the foreground (`useSmsCapture`) and in the daily background task.
- **Last 90 days:** *Import the last 90 days* reads the SMS inbox from that date onwards (`readInbox`, paged, oldest first) through the same filter and parser. It reports "Found N transactions: X added, Y already in Hisaab", and it's safe to run again.
- **Two gates:** the Kotlin filter (`SmsFilter.kt`) runs before anything is stored; the JS side re-checks every item (`filter.ts`) and then parses it. Personal messages never reach the database.
- **Date:** the date written in the message, or else the day it was received.

Code: `modules/sms-capture` (Kotlin: `SmsReceiver`, `SmsFilter`, `SmsStore`, `SmsCaptureModule`), `src/features/smscapture/` (`filter.ts`, `ingest.ts`, `native.ts`), `src/app/sms-capture.tsx`.

## Payment-app notifications

*Settings → Auto-capture payments* (Play build). With Android's *Notification access* on, `PaymentNotificationListener` keeps notifications only from an allowlist:
- Google Pay, PhonePe, Paytm, BHIM, Amazon Pay and CRED;
- the SBI, HDFC, ICICI, Axis and Kotak apps;
- Google and Samsung Messages, which show bank SMS as notifications;

and only when the notification mentions a rupee amount. Captured items are queued (max 200) and drained like SMS. Payment apps put the useful part in the title ("₹250 paid to Swiggy"), so the title and body are parsed together.

Code: `modules/notification-capture`, `src/features/autocapture/`, `src/app/autocapture.tsx`.

## Share to Hisaab

Share any text into Hisaab from another app's share menu: an order confirmation email (Swiggy, Zomato, Zepto, Blinkit, Amazon, Flipkart, Myntra, BigBasket and ~30 more brands), a bank/UPI SMS, a receipt or a payment screen's text. Hisaab reads it on the phone and puts a draft in the Bills inbox; no permission, nothing leaves the phone.

- **Amount:** from the order's total line, never item prices, MRP, discounts, fees, taxes or "you saved".
- **Merchant:** the brand, or the From: line.
- **Date:** the order date, the email date, or today.
- **Refunds** become money in; cancelled orders, failed payments and offers are ignored.
- **Dedupe:**
  - the same order shared twice does nothing;
  - a shared bank SMS matches the same pasted SMS by UPI ref;
  - if the payment is already in the inbox from SMS or a notification (same amount, direction and day), the shared order only enriches it with brand, order id and category.

Code: `modules/share-intent`, `plugins/withShareIntent.js`, `src/domain/orderText.ts`, `src/features/share/`, `src/app/shared.tsx`.

## CSV expense import

*Settings → Import expenses (CSV)* brings a whole trip or group over from another app or a spreadsheet: one row per expense, `group,date,description,category,amount,currency,paid_by,split`, plus an optional `type`: `expense` (default), `deposit` (money `paid_by` handed to the one person in `split`; not spending) or `discount` (money `paid_by` got back on bills, shared by `split`). An optional `time` (`21:30` or `9:30 PM`) sets the time of day; a file with times still matches the same entries without them. Amounts are always positive. The user picks which name is "me"; groups and people are created as needed. Names match regardless of case and spacing. Rows identical to an entry already in the group are skipped, including one since marked as a deposit, so re-importing is safe.

Code: `src/domain/importCsv.ts`, `src/db/repo/importer.ts`, `src/app/import.tsx`.

## No duplicates, whichever way a payment arrives

One UPI payment usually announces itself several times: the bank's SMS, the payment app's notification, Google Messages' notification of that SMS, and maybe an order email the user shares. Hisaab keeps **one** draft.

1. **Exact keys** (`drafts.dedupe_key` is unique):
   - `ref:<UPI ref>` whenever a reference is present, shared by paste, SMS capture, notifications and share;
   - for an SMS with a date but no reference, the parser's `h:<hash>` of the text (pasting the same SMS later matches);
   - for an SMS with neither, `s:<sender>:<day>:<hash>`;
   - for notifications without a reference, `n:<app>:<time>:<hash>`;
   - for shared orders, `share:<merchant>:<order id>`.

   Re-reading the same message (live and then backfill, a second backfill, a second paste) adds nothing.
2. **Cross-source twins:** a payment can arrive without a shared reference, e.g. the PhonePe notification and the bank SMS. A draft from a *different* channel counts as the same payment when:
   - it has the same direction and amount;
   - it arrived within **15 minutes**, or on the same day when there's no receive time (pasted text);
   - it hasn't already been paired.

   The newer item then **enriches** the existing draft (payee name, reference, account) instead of adding a second one. Each draft pairs at most once, so two real ₹480 payments two hours apart stay two drafts.
3. **Inbox → ledger:** once a draft is added or dismissed, its key stays, so the same message can't bring it back.

Code for the twin rules: `src/features/smscapture/ingest.ts`, `src/features/autocapture/ingest.ts`, `src/db/repo/drafts.ts`, `src/features/share/ingest.ts`.

## Privacy summary

- Raw SMS, notification and shared text stay in the inbox on the phone. They're never synced, uploaded or put in exports or JSON backups.
- No source sends anything over the network. Sync (optional) carries only expenses the user saved.
- Every capture is opt-in and can be turned off in Android settings: SMS permission, Notification access.
- Details for Google Play: [privacy-policy.md](privacy-policy.md), [play/permissions.md](play/permissions.md), [play/data-safety.md](play/data-safety.md).
