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
   customer) **just uploads the receipt photo** — the app reads it in the
   browser with Tesseract.js (CDN) and auto-fills the sale date, invoice
   number, customer name and mobile, item, total, advance and balance.
   Staff see what was read in a **"Check what was read" panel, fix any
   wrong value, then tap "Use these details"** — nothing is sent to the
   customer with unreviewed values. The deadline fills in as
   **sale date + 7 days** (confirmed by Sameer, 2026-12-03, from his paper
   receipts), so the 2-day reminder is due on **sale date + 5 days**.
   If the receipt shows a **written delivery date**, that is used instead
   and the difference from the 7-day date is shown, never silently
   overridden (e.g. LPO 1234: sale 2/12/2026, written delivery 7/12/2026 —
   5 days, 2 days before the 7-day deadline of 9/12/2026). **The manual
   fields stay on every order card below the auto-read panel** — staff can
   always type or correct any field by hand, and if the auto-read cannot
   work (offline, unclear photo) the manual fields are the fallback.
   Walk-in / paper-only orders: the "Add an order from a receipt photo"
   card at the top of the staff page creates a new order from a photo
   alone (email and area are often not on the receipt, so they may stay
   empty). Then staff send the receipt to the customer on WhatsApp.
4. **Deadline reminder: ONLY to +971 55 485 0711** (the Humble Home website
   phone), 2 days before the deadline (`deadline − 2 days`). It goes
   nowhere else — NOT to the customer, NOT to the team number. **Uploading
   a receipt sends nothing to that number** (Sameer's correction,
   2026-12-03): the only message to it is the reminder, on its due day,
   with ALL the order information in it — order number, sale date,
   deadline, customer name/phone, item/size/colour/fabric, total,
   advance, balance and receipt number. The staff page has a **reminder
   queue** at the top: before the due date each reminder is "Scheduled"
   (due date shown, no link to that number anywhere); on/after the due
   date it is "DUE" with the full ready-to-send text and the one
   `wa.me` link to +971 55 485 0711; after staff tap "Reminder sent"
   it is "Sent" and the link is gone.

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
- The 2-day reminder is **scheduled in a queue, not sent by itself**.
  Uploading a receipt sends nothing to +971 55 485 0711 — the only
  message to that number is the reminder, on its due day, with all the
  order information in it. On the due day the queue shows the full
  ready-to-send text and one `wa.me` link; staff still tap Send in
  WhatsApp. Truly automatic sending with no tap needs a WhatsApp
  Business API account (Meta Cloud API or a provider such as Twilio)
  plus a backend that holds the orders and runs a reminder job.
  Nothing was bought or signed up for — do not claim the reminder
  sends itself from this static page.
- Orders and receipt photos live in **this browser's localStorage only**.
  An order placed on a customer's phone does NOT appear on the team's
  computer until orders move to a shared store (e.g. Supabase).
- **The staff page has NO login in this draft.** Before it goes live it
  MUST be protected with a team login (one team email + password,
  server-side). Do not publish it open — it shows customer names and
  phone numbers.
- The deadline is read from the receipt photo by OCR (see above) and
  calculated from the sale date (sale + 7 days); a written delivery
  date on the receipt overrides it, with the difference shown. Staff
  can still type or change the sale date / deadline by hand — the
  manual fields always stay on the page.
- **Reading a receipt is NOT 100% accurate — built 2026-12-03, see
  `parseReceiptText()` in `app.js`.** The photo is read in the browser by
  Tesseract.js v5 from a CDN, so it needs internet to load; if it cannot
  load, the staff page falls back to the manual fields. Printed headers,
  dates and numbers read best; **handwritten names, items and amounts are
  often misread** — the parser was tested on the text of Sameer's 3 real
  receipts (Invoice 1244, LPO 1234, Invoice 1197 — 54 parser checks pass),
  but real OCR of handwriting will be worse than those typed texts.
  That is why the review step is mandatory, low-confidence and empty
  fields are highlighted, and nothing is sent with unreviewed values.
  Sameer will tell the team to write clearly on the receipts so the
  auto-read works better. The manual fields always stay on the page.

## Status

Draft, NOT deployed live, no domain bought. Build/verification: see commit
history. Do not deploy or go live until Sameer checks it.
