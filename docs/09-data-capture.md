# Getting transactions into Hisaab

Typing every expense is what makes people give up on trackers, so Hisaab reads transactions from the places they already appear: bank messages, payment-app notifications and order emails. Every source lands in the same place, the **Bills inbox**. There each item is a *draft* that the user adds as an expense or income (or dismisses) with one tap. Nothing is added to the ledger behind the user's back.

All reading and parsing happens **on the phone**. The words of a message, notification or email never leave it. They aren't even kept: only what was read from them is, in the draft. Only the expenses the user saves sync, and only if sync is on.

| Source | What the user does | Needs | Available in |
|---|---|---|---|
| [Paste bank SMS](#paste-bank-sms) | Copies messages into the Bills inbox | Nothing | Every build |
| [Bank SMS capture](#bank-sms-capture) | Allows SMS access once; reads older messages on request, up to a year back | `READ_SMS`, `RECEIVE_SMS` | Play build only |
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
  - the body has a rupee amount and debit/credit wording, and isn't an OTP. SBI's "debited by 150.0" (no currency), Union Bank's "Rs:430.00" and Bank of Baroda's "Dr. from A/C" count too.

  Kept messages wait in a private queue (max 300). The app moves them into the inbox on start, on every return to the foreground (`useSmsCapture`) and in the daily background task.
- **Older messages:** *Find older payments*, in *Bills → Older bank messages* and on the Bank SMS screen, reads the SMS inbox for the last 90 days, 6 months or year (`LOOK_BACK`), through the same filter and parser. It goes page by page (`readInbox`, oldest first) and writes in steps of 50, so the count moves and the app stays usable. It reports how many payments it found, how many are new and how many were already there, and it's safe to run again. Until SMS access is allowed, the card in Bills only opens the Bank SMS screen, where the disclosure is.
- **Two gates:** the Kotlin filter (`SmsFilter.kt`) runs before anything is stored; the JS side re-checks every item (`filter.ts`) and then parses it. Personal messages never reach the database.
- **Date:** the date written in the message, or else the day it was received.

Code: `modules/sms-capture` (Kotlin: `SmsReceiver`, `SmsFilter`, `SmsStore`, `SmsCaptureModule`), `src/features/smscapture/` (`filter.ts`, `ingest.ts`, `native.ts`, `OlderMessages.tsx`), `src/features/bills/Inbox.tsx`, `src/app/sms-capture.tsx`.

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

   Re-reading the same message (live and then backfill, a second backfill, a second paste) adds nothing. That includes a message that was paired with another one (below): its key is kept in `payload_json.pairedWith`.

   Two SMS with exactly the same words and no reference can still be two payments (₹40 twice at one shop). When older messages are read, Hisaab counts them: one more in the phone's inbox than it knows adds one more draft (`…@2`). Within 10 minutes they count as one text that was delivered twice.
2. **Cross-source twins:** a payment can arrive without a shared reference, e.g. the PhonePe notification and the bank SMS. A draft from a *different* channel counts as the same payment when:
   - it has the same direction and amount;
   - it arrived within **15 minutes**, or on the same day when there's no receive time (pasted text);
   - it hasn't already been paired;
   - the two don't have different UPI references. Two 12-digit numbers are two payments.

   For SMS a channel is the bank, not the route: `AX-HDFCBK` and `VM-HDFCBK-S` are the same one, and a bank says each payment once.

   The newer item then **enriches** the existing draft (payee name, reference, account) instead of adding a second one. Each draft pairs at most once, so two real ₹480 payments two hours apart stay two drafts.
3. **Inbox → ledger:** once a draft is added, linked or dismissed, its key stays, so the same message can't bring it back. The text of the message is deleted at that moment.

## Matching with what's already in Hisaab

People type expenses in before (or without) the bank's message, so every waiting draft is compared with the ledger each time the inbox is drawn. That covers drafts from any source and any age. The rules are in `src/domain/matchPayment.ts`, the rows come from `src/db/repo/draftMatch.ts`.

- **Compared with:** bills I paid (the amount I handed over, not my share), money back on a bill, incomes, and settle-ups and deposits to or from me. Never a bill someone else paid. A foreign-currency entry counts with the rupees it came to.
- **Score:** amount, day and payee's name together. The same amount can be up to 6 days off (11 when the name fits; 3 for small round amounts such as ₹20, which repeat all week). A similar amount, up to 5% off, has to be nearer. A round number or a bank's fee is a better reason to differ than none.
- **One to one:** an entry is suggested for one payment (or one set, below) only, the best fit first. Two ₹480 payments and one ₹480 bill give one suggestion and one new draft. An entry whose messages cover it is not suggested again.
- **One bill, paid in parts:** ₹850 for lunch and ₹40 for a soda six minutes later are one bill of ₹890. Payments to the same payee within 3 hours (on the same day when the time isn't known) are also tried as a sum, and shown on one card: *Yes, link both*. A payment without a payee's name joins only within 30 minutes and for the exact sum. *They're separate* is remembered in `payload_json.apart`.
- **What is still open:** `result_id` can point several drafts at one entry. When they add up to less than the entry, the rest is open: later payments that fit it are offered for it, and it's said after linking and on the entry's own page (*Bank payments*, `src/app/bill-payments.tsx`). There a payment can be taken off again, another one of that day added (dismissed ones too), or the rest closed with *That's all of it* (`payload_json.whole`). Less than ₹10 or 1% isn't mentioned; that's rounding.
- **Not in Hisaab yet:** payments to one payee within the hour that nothing explains share a card too, with *Add as one expense*. Never by itself, and not for a friend with an open balance.
- **The person decides:** *Yes, link it* closes the draft (`status = added`, `result_id` = the entry) and changes nothing in the entry. *Pick another* lists everything around that day, with a search over all of it, and other payments of that day to take along (`src/app/match.tsx`). *It's new* is remembered in the draft's `payload_json.notSame`. *Link all* covers only the same amount within a day with no second candidate, and asks first. Everything has *Undo*.
- **Settling up:** when a balance is open in that direction and the message has the friend's UPI ID, their name, or exactly the open amount, the card offers *Settle up with …*. The payment is recorded on the day and time of the message. With two friends to choose from it doesn't guess; the list under *Already added? Find it* has everyone.
- **Long inboxes:** more than 12 drafts are folded into months, 20 cards at a time, each month with *Dismiss all*. Chips show only the matched ones or only the new ones.

Code for the twin rules: `src/features/smscapture/ingest.ts`, `src/features/autocapture/ingest.ts`, `src/db/repo/drafts.ts`, `src/features/share/ingest.ts`.

## Payments that no message comes for

Some banks send no SMS for small UPI payments, and from January 2027 the RBI lets banks leave it out for electronic payments of ₹500 or less. Such a payment can't be in the phone's inbox, so *Older bank messages* won't find it either. The payment app's own notification still comes, so *Auto-capture payments* picks it up. When it's a part of a bill, the bill shows that part as open.

## Privacy summary

- **The words are never kept.** SMS, notification and shared text is read and then dropped, the subject line of a shared mail included. A draft has only what was read: amount, date, payee, reference, account digits, the sender or app, and `textNotes` in `payload_json` (`upi`: it was a UPI payment; `payee`: the other side's UPI ID; `ids`: every UPI ID in it, when it isn't clear whose). So no words are synced, uploaded, exported, or in Android's own backup, which copies the database file.
- **Waiting messages:** what arrives while the app is closed waits in private SharedPreferences (`SmsStore.kt`, `CaptureStore.kt`) and is emptied when it's read. `plugins/withBackupRules.js` leaves both files out of Android's backup and of a move to a new phone, and the app's log and the photo for shared pictures too.
- **Phones updated from build 33 or older** had the words in `drafts.raw_text`. Migration 12 writes down what the app needs of them (`src/db/dropMessageText.ts`) and drops the column. The first start then rewrites the whole file once (`src/db/open.ts`), because SQLite leaves changed and deleted rows readable in it. The next backup replaces the older one on Google's side.
- No source sends anything over the network. Sync (optional) carries only expenses the user saved.
- Every capture is opt-in and can be turned off in Android settings: SMS permission, Notification access.
- Details for Google Play: [privacy-policy.md](privacy-policy.md), [play/permissions.md](play/permissions.md), [play/data-safety.md](play/data-safety.md).
