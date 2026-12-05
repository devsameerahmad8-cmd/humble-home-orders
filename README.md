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
   customer) **just uploads the receipt photo** — there is only ONE upload
   on the staff page, the big one at the top. The second upload that used
   to sit on every order card was removed 2026-12-04 at Sameer's
   instruction ("only staff can access this website… the staff will
   itself upload the file, not the others"): customers never upload a
   receipt, and staff upload it once at the top, which creates the order
   from the receipt. For an order already placed online, staff type the
   sale date by hand on its card instead of re-uploading the receipt
   (that would make a second order). The app reads the photo in the
   browser with Gemini Flash on the FREE API tier first (server-side,
   key in Vercel env vars only — no billing, no Premium, no paid
   model, ever; see SETUP-GEMINI-FREE-READER.md), falling back to
   Tesseract.js (CDN) in the browser when Gemini is not set up or
   its free quota is used up for the day. It auto-fills the sale date, invoice
   number, customer name and mobile, item, total, advance and balance.
   Staff see what was read in a **"Check what was read" panel, fix any
   wrong value, then tap "Use these details"** — nothing is sent to the
   customer with unreviewed values. The deadline fills in as
   **sale date + 7 days — ALWAYS, permanently, never 10 days**
   (confirmed by Sameer, 2026-12-03, locked in again 2026-12-04; pinned
   by a test: 21/11/2026 → deadline 28/11/2026), so the 2-day reminder
   is due on **sale date + 5 days**. All dates are picked with a
   professional calendar popup (month navigation, today highlighted,
   chosen date filled gold, typing DD/MM/YYYY still works) — picking a
   sale date still auto-fills the deadline as sale + 7, always.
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
   empty). Staff do NOT send the receipt to the customer from this site
   (removed 2026-12-04 at Sameer's instruction: the site is for the
   deadline reminder only — staff upload the receipt only to get the
   deadline from it).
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
5. **Automatic sending (built 2026-12-03, email added 2026-12-04,
   needs setup — see `SETUP-AUTOMATIC-REMINDERS.md`):** orders are
   shared in Firestore (via `/api/orders` — the browser never holds
   Firebase keys), and a Vercel Cron job (`GET /api/cron/reminders`,
   daily 04:00 UTC = 09:00 PKT) sends each due reminder by itself:
   **by email to BOTH `enquiry@humblehomefurniture.com` and
   `humblehome2025@gmail.com`** (FormSubmit, no key — due day only,
   deadline − 2 days, never on the deadline day itself), and, if
   WhatsApp is set up, as an approved template message
   (`humble_home_delivery_reminder`) to +971 55 485 0711. The
   website number is NOT a sender — it stays on normal WhatsApp
   for leads; email is the route. Each channel is marked sent only
   after that channel actually succeeded, so a failed channel is
   retried without re-sending the one that worked. No tap, no click
   by staff. Env vars needed in Vercel: `FIREBASE_SERVICE_ACCOUNT_JSON`,
   `CRON_SECRET` (required for email); `WHATSAPP_PHONE_NUMBER_ID`,
   `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN`
   (permanent token from a Meta system user) only if WhatsApp is
   wanted too; optional `REMINDER_EMAILS` (defaults to both team
   addresses). No token or secret is in this repo.

## Run it

```bash
python3 -m http.server 8000
# open http://localhost:8000/#/order  (customer)
# open http://localhost:8000/#/orders (staff)
```

Locally, `/api/*` is not served by the static server, so
`/api/config` says "not configured" and the app works on
localStorage only — that is the expected fallback. The API runs on
Vercel (serverless functions in `api/`, cron in `vercel.json`).

```bash
npm test   # reminder / due-date / template tests (api/_lib/*)
```

## Honest limits — what is NOT automatic yet

- A `wa.me` link only opens WhatsApp with the text ready. The person
  still taps Send. It cannot attach the receipt photo by itself — staff
  tap the link, then Attach in WhatsApp and pick the same photo, then Send.
- **Automatic sending works only after the setup in
  `SETUP-AUTOMATIC-REMINDERS.md` is done** (Firestore service account
  + `CRON_SECRET` in Vercel env vars — that alone is enough for the
  automatic email; WhatsApp Cloud API credentials + the template
  approved by Meta + the sender number registered on the Cloud API
  are only needed if WhatsApp sending is wanted too). Until then the
  2-day reminder is **scheduled in a queue, not sent by itself** — on
  the due day the queue shows the full ready-to-send text and one
  `wa.me` link; staff still tap Send in WhatsApp. Uploading a receipt
  sends nothing to +971 55 485 0711 — the only message to that number
  is the reminder, on its due day, with all the order information in
  it. Nothing was bought or signed up for — the code is built, the
  Firebase setup is still needed before it can send by itself.
  **Email activation:** the first FormSubmit send to an address that
  has never had a FormSubmit form only triggers an "Activate Form"
  email to that inbox — click it once (check spam too), or that
  address's reminders will keep failing and retrying. No real test
  email has been sent yet — send one only with Sameer's go-ahead.
- Orders and receipt photos live in **this browser's localStorage only
  until the shared store is set up** (step 1 of the setup guide).
  An order placed on a customer's phone does NOT appear on the team's
  computer until then. Receipt photos are NEVER sent to the shared
  store (Firestore documents cap at 1 MB, photos can be 2 MB) — they
  stay in the staff browser only.
- **The staff page has NO login in this draft.** Before it goes live it
  MUST be protected with a team login (one team email + password,
  server-side). Do not publish it open — it shows customer names and
  phone numbers.
- The deadline is read from the receipt photo by OCR (see above) and
  calculated from the sale date — **sale + 7 days, ALWAYS, permanently,
  never 10 days** (Sameer, 2026-12-04); a written delivery
  date on the receipt overrides it, with the difference shown. Staff
  can still type or change the sale date / deadline by hand — the
  manual fields always stay on the page.
- **Reading a receipt is NOT 100% accurate — built 2026-12-03, tuned
  2026-12-04, see `parseReceiptText()` in `app.js`.** The photo is read in the browser by
  Tesseract.js v5 from a CDN, so it needs internet to load; if it cannot
  load, the staff page falls back to the manual fields. The reader runs
  **two passes** (photo as taken, then cleaned: 2x bigger, grey, more
  contrast) and merges them field by field — on Inv 1244 the raw photo
  reads the invoice number and the cleaned photo reads "Sofa Bed", and
  neither pass alone reads both. This is tuning, NOT training:
  Tesseract itself is unchanged. Printed headers,
  dates and numbers read best; **handwritten names, items and amounts are
  often misread** — the parser was tested on the text of Sameer's 3 real
  receipts (Invoice 1244, LPO 1234, Invoice 1197 — 54 parser checks pass),
  plus real Tesseract reads of the Inv 1244 photo (`tests/receipt-ocr.test.js`):
  the merged read gets the invoice number (1244) and the item (Sofa Bed)
  right, the name comes back close but garbled ("NAV ERD"), and the
  handwritten sale date, phone, advance and balance do NOT read at all —
  staff must type those by hand. The total can also misread (955 instead
  of 5250 on this photo), so amounts must be checked too.
  That is why the review step is mandatory, low-confidence and empty
  fields are highlighted, and nothing is sent with unreviewed values.
  Sameer will tell the team to write clearly on the receipts so the
  auto-read works better. The manual fields always stay on the page.

## Status

Draft, NOT deployed live, no domain bought. Build/verification: see commit
history. Do not deploy or go live until Sameer checks it.
