# Humble Home Orders

Standalone order automation for Humble Home — **separate repo, separate app**,
NOT part of the Humble Home website (`code4lifestyle/humblehome`) and NOT on
`humblehomefurniture.com`. Created 2026-12-03 at Sameer's instruction:
"it should be a new repo, we can not do that in a same domain".

Source: the draft on branch `order-automation-receipt-reminder` in
`code4lifestyle/humblehome` (commits `5d1d3fe`, `7755a0b`, documented in
`livora/docs/order-automation.md`). That branch was NOT merged into the
Humble Home website; nothing was changed in that repo. This app is a plain
static extraction of that draft — same fields, same validation, same
HH-1001 numbering, same WhatsApp message texts, same 2 MB receipt-photo
limit — rebuilt as vanilla HTML/CSS/JS with no framework and no build step,
so it runs anywhere a static site runs.

## How it works

1. **Customer** — `index.html#/order`: service (Furniture / Curtains /
   Marble), item, name, WhatsApp number, email, area in Dubai, optional
   free-visit date and notes. No price, no payment. On submit they get
   order number `HH-1001`, `HH-1002`, … and a receipt. An email copy goes
   to `enquiry@humblehomefurniture.com` (FormSubmit, fire-and-forget).
   Two WhatsApp links are offered: send the order to the team, and send
   the receipt to the customer's own WhatsApp.
2. **Order goes to WhatsApp +971 52 230 7573** (team number) via a `wa.me`
   link with the order text ready.
3. **Staff** — `index.html#/orders`: a Humble Home staff member (NOT the
   customer) uploads the receipt photo (max 2 MB), types the **sale date**
   from that receipt, and the deadline fills in automatically as
   **sale date + 7 days** (confirmed by Sameer, 2026-12-03, from his paper
   receipts). The 2-day reminder is therefore due on **sale date + 5 days**.
   If the receipt shows a **written delivery date**, staff enter that
   instead — it is used as the deadline and the difference from the
   7-day date is shown on the staff page, never silently overridden
   (e.g. LPO 1234: sale 2/12/2026, written delivery 7/12/2026 — 5 days,
   2 days before the 7-day deadline of 9/12/2026). Staff can still change
   the deadline by hand. Then they send the receipt to the customer on
   WhatsApp.
4. **Deadline reminder: ONLY to +971 55 485 0711** (the Humble Home website
   phone), 2 days before the deadline (`deadline − 2 days`). It goes
   nowhere else — NOT to the customer, NOT to the team number. The staff
   page flags "Reminder due today" and shows the one reminder link.

## Run it

```bash
python3 -m http.server 8000
# open http://localhost:8000/#/order  (customer)
# open http://localhost:8000/#/orders (staff)
```

No build, no install, no server code. Any static host works.

## Honest limits — what is NOT automatic yet

- A `wa.me` link only opens WhatsApp with the text ready. The person
  still taps Send. It cannot attach the receipt photo by itself — staff
  tap the link, then Attach in WhatsApp and pick the same photo, then Send.
- The 2-day reminder is flagged on the staff page, not sent by itself.
  Full automatic sending needs a WhatsApp Business API account (Meta Cloud
  API or a provider such as Twilio) plus a backend that holds the orders
  and runs a reminder job. Nothing was bought or signed up for.
- Orders and receipt photos live in **this browser's localStorage only**.
  An order placed on a customer's phone does NOT appear on the team's
  computer until orders move to a shared store (e.g. Supabase).
- **The staff page has NO login in this draft.** Before it goes live it
  MUST be protected with a team login (one team email + password,
  server-side). Do not publish it open — it shows customer names and
  phone numbers.
- The deadline is typed by staff from the receipt photo. Reading it
  automatically would need OCR — not built; receipt layouts vary and OCR
  misreads dates. The sale date is typed in and the deadline is
  calculated from it (sale + 7 days); a written delivery date on the
  receipt overrides it, with the difference shown.

## Status

Draft, NOT deployed live, no domain bought. Build/verification: see commit
history. Do not deploy or go live until Sameer checks it.
