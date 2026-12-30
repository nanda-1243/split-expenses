# Phase 4 — UI/UX & Screen Blueprint

## Design principles
1. **Answer "where do I stand?" in under 1 second.** The net balance is the first thing on Home.
2. **Add an expense in under 10 seconds.** The amount field is focused on open with the numeric keypad, smart defaults fill the rest, and save is one tap.
3. **Color means direction, always.** Green = owed to you, red/orange = you owe, grey = settled. Never decorative.
4. **No dead ends offline.** Every screen works without a network. A small "Saved on device · will sync" chip appears only when relevant (M2).
5. **Nothing locked.** No crowns, no "Pro" badges, no blurred charts.

Typography: system font, tabular numbers (`fontVariant: ['tabular-nums']`) for all amounts. 8-pt spacing grid. Minimum 44-pt touch targets.

## Navigation

```
Root Stack (expo-router)
├── (tabs)                         Bottom tabs
│   ├── index        Home          🏠
│   ├── groups       Groups        👥
│   ├── add          [ ＋ FAB ]    center, raised; opens /expense/new modal
│   ├── insights     Insights      📊
│   └── settings     You           ⚙️
├── expense/new      (modal)       add/edit (?id=, ?groupId=)
├── group/new        (modal)
├── group/[id]                     group detail + settle up
├── group/fix-timeline             ?id: drag entries into the order they happened; Fix sets dates and times
├── settle           (modal)       ?groupId&from&to&amount&currency
└── person/[id]                    friend detail (M2)
```

Deep links come for free from file routes: `hisaab://group/<id>`, `hisaab://expense/new?groupId=<id>`.

---

## 1. Home / Dashboard

```
┌─────────────────────────────────────┐
│ Hisaab                        (⚙)   │
│ ┌─────────────────────────────────┐ │
│ │ Overall, you are owed           │ │
│ │ ₹2,450.00                       │ │  ← green / red / "All settled up 🎉"
│ │ ┌──────────────┬──────────────┐ │ │
│ │ │ You are owed │ You owe      │ │ │
│ │ │ ₹3,200 ▲     │ ₹750 ▼       │ │ │
│ │ └──────────────┴──────────────┘ │ │
│ └─────────────────────────────────┘ │
│ ┌ This month ─────────────────────┐ │  ← quick insight, taps → Insights
│ │ You spent ₹18,240  ·  ▲12% vs Nov│ │
│ │ Top: 🍽️ Food ₹6,100             │ │
│ └─────────────────────────────────┘ │
│ FRIENDS                             │
│ (A) Asha          owes you ₹1,200   │
│ (R) Ravi          you owe ₹750      │
│ RECENT ACTIVITY                     │
│ 🍽️ Added “Dinner” · ₹1,500  2h ago  │
│ 💸 Ravi paid you ₹2,000 via UPI     │
├─────────────────────────────────────┤
│  🏠     👥     (＋)    📊     ⚙️      │
└─────────────────────────────────────┘
```
Data: `dashboard(db, me)` + `periodSummary` + `categoryBreakdown` + `recentActivity`.

## 2. Groups & Friends

```
┌─────────────────────────────────────┐
│ Groups                   [+ New]    │
│ ┌─────────────────────────────────┐ │
│ │ 🧳 Goa Trip           you are   │ │
│ │    4 people           owed      │ │
│ │                       ₹2,000    │ │ green
│ ├─────────────────────────────────┤ │
│ │ 🏠 Flat 302           you owe   │ │
│ │    3 people           ₹750      │ │ red
│ ├─────────────────────────────────┤ │
│ │ 🎉 Diwali party       settled up│ │ grey
│ └─────────────────────────────────┘ │
│ Archived (2) ▸                      │
└─────────────────────────────────────┘
```

## 3. Add Expense (modal, under 10 seconds)

```
┌─────────────────────────────────────┐
│ ✕  Add expense                Save  │
│                                     │
│ [ 🧳 Goa Trip ▾ ]   [ 📅 Today ▾ ]  │  ← group chip (Personal / any group)
│                                     │
│           ₹ 1,500                   │  ← autofocus, numeric keypad, 40pt
│  ┌───────────────────────────────┐  │
│  │ What was it for?  Dinner      │  │
│  └───────────────────────────────┘  │
│  🍽️ 🛒 🚕 ✈️ 🏠 💡 🛍️ 🎬 …        │  ← category chips (horizontal scroll)
│                                     │
│  Paid by  [You ▾]   (multiple…)     │
│  Split    [Equal][Exact][%][Shares][±]│
│  ☑ You      ₹500                    │
│  ☑ Asha     ₹500                    │
│  ☑ Ravi     ₹500                    │
│  ✓ Split equally · ₹500/person      │  ← live validation line
└─────────────────────────────────────┘
```

**Fast path:** open → type `1500` → type `Dinner` → Save. Group defaults to the one you came from (or the last used), the payer to you, and the split to Equal among all members. The category is guessed from the description keywords (M3: learned from history).
**Validation** is inline and never a blocking alert. Save stays disabled until the split balances, and the footer says exactly what's off ("₹120 left to assign").

## 4. Insights (analytics, free)

```
┌─────────────────────────────────────┐
│ Insights                    [⤓ CSV] │
│ [This month][Last month][3M][Year][…]│ ← range chips; custom range sheet
│ ┌──────────┬──────────┬──────────┐  │
│ │My spend  │I paid    │Net lent  │  │
│ │₹18,240   │₹22,900   │+₹4,660   │  │
│ └──────────┴──────────┴──────────┘  │
│ Personal ₹6,100 · Shared ₹12,140    │
│                                     │
│   ◔ donut: by category              │ ← tap slice → filtered expense list
│ 🍽️ Food       ███████████  ₹6,100   │
│ 🚕 Transport  ██████       ₹3,250   │
│ 🛒 Groceries  ████         ₹2,400   │
│                                     │
│ Monthly trend (12 months)           │
│  ▂▃▅▃▆█▅▃▄▆▇▅  my spend vs cash out │
│                                     │
│ Top merchants                       │
│ Swiggy ₹3,400 · Uber ₹2,100 · …     │
└─────────────────────────────────────┘
```
M1 ships the summary tiles, category bars, monthly bars and top merchants, rendered with plain Views (no chart dependency). M3 adds the Skia donut and line charts via `victory-native`, drill-down and export.

## 5. Group Detail & Settle Up

```
┌─────────────────────────────────────┐
│ ‹  🧳 Goa Trip                  ⋯   │
│ Total spent ₹24,300 · 4 people      │
│ ┌ Balances ─────── Simplify [●──] ┐ │
│ │ Ravi → You        ₹2,000 [Settle]│ │
│ │ Asha → Neha       ₹450   [Settle]│ │
│ └─────────────────────────────────┘ │
│ EXPENSES                            │
│ 2 Dec  🍽️ Dinner    Ravi paid ₹1,500│
│                     you borrowed ₹1,000│
│ 1 Dec  ✈️ Villa     You paid ₹9,000 │
│                     you lent ₹6,000 │
│ 3 Dec  💸 Ravi paid You ₹2,000 (UPI)│
└─────────────────────────────────────┘

Settle modal
┌─────────────────────────────────────┐
│ You pay Ravi                        │
│            ₹ 2,000.00               │  ← editable (partial settle)
│ [ Pay ₹2,000 with UPI ]             │  ← only if payee has a UPI ID and you're the payer
│ [ Record cash payment ]             │
│                                     │
│ After returning from the UPI app:   │
│ “Did the payment go through?”       │
│   [Yes, record it]   [No]           │
└─────────────────────────────────────┘
```

## Accessibility
- All amounts have `accessibilityLabel`s like "Asha owes you 1,200 rupees". Direction is not conveyed by color alone (the text says "owes you" / "you owe").
- Dynamic type: no fixed heights on text containers.
- Haptic tick on save and on settle (`expo-haptics`).
