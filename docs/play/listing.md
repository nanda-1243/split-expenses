# Google Play: store listing kit

Copy-paste into *Play Console → Grow → Store presence → Main store listing*. Character limits are noted; the texts below fit.

## App details

**App name** (≤ 30): `Hisaab: Split Bills & Expenses` (30)

**Short description** (≤ 80):
`Free bill splitter & expense tracker. Offline, private, no ads, nothing locked.` (79)

**Full description** (≤ 4000):

```
Hisaab is a free bill splitter and expense tracker that respects your money and your privacy. Every feature is unlocked: no subscriptions, no ads, no "premium".

SPLIT WITH FRIENDS
• Groups for trips, flatmates, couples and events, plus one-to-one balances
• Split equally, by exact amounts, percentages, shares or adjustments
• Several people can pay for one bill
• Simplified settle-up: the fewest payments to clear everyone
• Settle by UPI in one tap, or record cash
• Friendly reminders with a UPI link, sent through any chat app
• Trip summary: day-wise spend (tap a day to see its bills), category totals and a clear statement per person
• Cost per member: what the trip really cost each person, whoever paid. Send it to your chat as a picture, on a drawn background, a photo from the app or your own
• Deposits: money handed to a friend for bookings isn't counted as spending
• Discounts and refunds, off one bill or several, shared fairly
• Share a group with friends on their own phones, with a notification when someone adds or changes a bill
• Group chat and comments on any expense, with report and block

TRACK YOUR OWN MONEY
• Personal expenses and income side by side
• Bills inbox: paste a bank SMS and Hisaab reads the amount, payee, date and UPI reference
• Auto-capture (optional): turns Google Pay, PhonePe, Paytm, CRED and bank payment notifications into drafts you confirm with one tap
• Bank SMS (optional): your bank's transaction texts become drafts automatically, including older ones already on your phone (up to a year), and matched with what you already added; OTPs and personal messages are ignored
• A bill paid in two or three goes stays one bill: payments that add up to it are shown together, and you see what is still open
• Share to Hisaab: share an order email or receipt from Swiggy, Zomato, Zepto, Amazon, Flipkart and more, and the total becomes a draft
• Import from a spreadsheet (CSV); the same payment is never added twice
• Recurring bills and income with reminders
• Rules: "Swiggy or Zomato is Food", applied automatically
• 30+ currencies with exchange rates saved at the time you spend

INSIGHTS, FREE AND UNLIMITED
• True spending (your share only), daily, monthly and custom ranges
• Category breakdown, 6-month trends, forecast for the month
• Budgets with alerts at 80% and 100%
• Natural search: "paid by Asha last month", "food > 500"
• Monthly PDF statement, CSV and JSON export

MAKE IT YOURS
• Seven looks: a red cloth bahi khata, a railway station board, colourful faces, or something quieter (silent, minimal, professional, classic)
• Light and dark mode

PRIVATE BY DESIGN
• Everything is stored on your phone and works fully offline
• No account needed. Sign in only if you want to share groups or back up
• Bank SMS and payment notifications are read on your phone and never uploaded
• No analytics, no tracking, no ads
• App lock with fingerprint or PIN, and hide from recent apps

Made for India, useful everywhere.
```

This copy is for builds with sync (`apk-23` and later; the release notes say *sync is on*). For a build without it, leave out the two lines about sharing a group and group chat, and end the account line after "No account needed".

If the build has `PLAY_INCLUDE_SMS=false`, also leave out the *Bank SMS (optional)* line and shorten the privacy line to "Payment notifications are read on your phone and never uploaded" until SMS is approved.

**Category:** Finance
**Tags** (choose up to 5 in the Console): Budgeting, Personal finance, Expense tracker, Bill splitting, Money management

## Contact details (required)
- Email: `nandagopal1000gb@gmail.com`
- Website (optional): `https://github.com/nanda-1243/split-expenses`
- Privacy policy: `https://github.com/nanda-1243/split-expenses/blob/main/docs/privacy-policy.md`

## Graphics
| Asset | Requirement | Source |
|---|---|---|
| App icon | 512 × 512 PNG, 32-bit, ≤ 1 MB | `docs/play/icon-512.png` (ready) |
| Feature graphic | 1024 × 500 PNG/JPG | `docs/play/feature-graphic.png` (ready) |
| Phone screenshots | 2–8; 16:9 to 9:16; each side 320–3840 px | `docs/play/screenshots/*.png` (1080 × 2400), in this order: 01 Home, 02 Trip bills, 03 Cost per person, 04 Add expense, 05 Insights, 06 Three looks |

Screenshots use made-up people (Asha, Ravi, Kiran, Meera). Don't replace them with real users' names.
