# Automatic reminders — setup guide

The reminder to **+971 55 485 0711** can now send itself — no tap, no
click by staff. It only works after the three steps below. Until then
the app keeps working exactly as before: orders in the browser, and
the reminder queue on the staff page as the one-tap fallback.

**What stays the same:** uploading a receipt sends NOTHING to
+971 55 485 0711. The only message to that number is the reminder, due
2 days before the delivery deadline (sale + 7 days deadline, so
sale + 5 days), with ALL the order information in it. Manual fields
stay editable and the OCR review step stays.

## How it works

1. **Shared store** — orders move from one browser's localStorage to
   Firestore. The customer page and the staff page both save to it, so
   an order placed on a customer's phone appears on the team's
   computer, and the sender can see it.
2. **Daily job** — Vercel Cron calls `GET /api/cron/reminders` every
   day at **04:00 UTC = 09:00 PKT** (see `vercel.json`). It picks the
   orders whose reminder is due that day and not yet sent, sends each
   one, and marks it Sent in Firestore so it is never sent twice.
3. **Email (added 2026-12-04, the main route now)** — the reminder is
   emailed to BOTH `enquiry@humblehomefurniture.com` AND
   `humblehome2025@gmail.com` via the same FormSubmit route the site
   already uses for new-order copies (no new account, no key, no
   password). Subject: "Humble Home delivery reminder — Order
   HH-xxxx due <deadline>", with ALL the order details in a table.
   **Due day only:** the email goes out on the reminder due day
   (deadline − 2 days = sale + 5 days) and NEVER on the deadline day
   itself. If the due-day send fails, the next day's run retries it
   (the day after the due day only — never on/after the deadline).
   The website number +971 55 485 0711 is NOT a sender: it stays on
   normal WhatsApp for leads, so email is the route instead.
4. **WhatsApp Cloud API** — the sender is a serverless function, not
   a link. It sends a **template message** to +971 55 485 0711,
   because the reminder goes out days after any chat with that number
   — outside Meta's 24-hour customer-service window, only template
   messages are allowed. **Email and WhatsApp are independent:** if
   WhatsApp is not configured, the email still sends (and vice
   versa). Each channel is marked sent only after that channel
   actually succeeded, so a failed channel is retried without
   re-sending the one that worked.

## Email activation — one click, once

FormSubmit sends mail to an address only after that address has been
activated once: the first submission to a new address does not
deliver the message — FormSubmit emails that address an "Activate
Form" link instead, and holds the submission for 30 days until it is
clicked. `enquiry@humblehomefurniture.com` already gets FormSubmit
copies from the site, so it should already be activated. **Check
`humblehome2025@gmail.com` (inbox + spam) for the activation email
after the first reminder run, and click "Activate Form" once.**
Until then, that address's sends fail in the cron log, are NOT
marked sent, and are retried the next day — the other address is
unaffected. A send that fails this way is a FormSubmit activation
issue, not a bug in the app.

## Step 1 — Firebase project (free, Spark plan)

Same pattern as the GTI dashboard project (`gti-dashboard-86fc5`),
but a **separate project for Humble Home Orders** — do not reuse
GTI's project.

1. In the Firebase console, create a project (e.g. name
   `humble-home-orders`), Analytics OFF, Spark (no-cost) plan.
2. Build > Firestore Database > Create database, Production mode,
   location `asia-south1` (Mumbai).
3. Project settings > Service accounts > **Generate new private
   key** — download the JSON file. Keep it safe; it is a secret.
4. No Firestore rules are needed: only the server (step 3) touches
   Firestore, using this service account. Nobody else can read or
   write the orders.

## Step 2 — WhatsApp Cloud API (Meta)

1. **Sender number.** Pick the number the reminders come FROM. A
   number registered on the Cloud API **cannot stay on the WhatsApp
   app on a phone** — it leaves the phone app. Use a separate Humble
   Home number if the team number must stay on a phone. (The
   reminders go TO +971 55 485 0711; the sender number is a different
   choice.) **Do NOT use the website number +971 55 485 0711 as the
   sender** (confirmed by Sameer, 2026-12-04): it is the public lead
   number, everyone knows it, and it stays on normal WhatsApp for
   leads only. Email is the route instead — WhatsApp sending is
   optional, email works without it.
2. Meta for Developers (`developers.facebook.com`): create an app,
   type Other > Business, add the **WhatsApp** product, open
   WhatsApp > API Setup, **Add phone number**, verify it by SMS/call.
   Copy the **Phone Number ID** and the **WhatsApp Business Account
   ID (WABA ID)** from that screen.
3. **Permanent access token** — the token on the API Setup screen
   expires in 24 hours, do NOT use it. Instead: Meta Business Suite
   > Settings > Users > **System Users** > create an Admin system
   user, Assign Assets: your app (Full Control) and your WhatsApp
   account (Full Control), then **Generate New Token**, app = your
   app, expiry **Never**, permissions
   `whatsapp_business_messaging` and `whatsapp_business_management`.
   Copy it at once — Meta shows it only once. **Never put it in the
   repo or in chat.**
4. **Template — must be approved by Meta before sending works.**
   WhatsApp Manager > Account tools > Message templates > Create:
   - Name: `humble_home_delivery_reminder`
   - Category: **Utility**
   - Language: English (`en`)
   - Body (exactly — `{{1}}` … `{{10}}` are filled in by the code):
     ```
     Humble Home — delivery reminder
     Order {{1}} (receipt {{2}}) is due for delivery on {{3}}.
     Customer: {{4}} ({{5}})
     Item: {{6}}
     Total: AED {{7}} (advance AED {{8}}, balance AED {{9}})
     Sale date: {{10}}. Please check the order is ready for delivery and installation.
     ```
   - Parameters, in order: 1 order no. (HH-1001), 2 receipt/invoice
     no., 3 delivery deadline, 4 customer name, 5 customer phone,
     6 item (with colour/fabric), 7 total, 8 advance, 9 balance,
     10 sale date. Same information as the full reminder text the
     staff queue shows.
   - Submit and wait for Meta's approval (usually hours, can be a
     day). Until it is approved, sends fail with a template error —
     that is normal, not a bug in the app.

## Step 3 — Vercel env vars (Production + Preview)

Vercel project `humble-home-orders` > Settings > Environment
Variables. **All values are secrets — env vars only, never in the
repo, never in chat.**

| Env var | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | The whole JSON file from step 1.3, pasted as one value |
| `WHATSAPP_PHONE_NUMBER_ID` | From step 2.2 |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | From step 2.2 (WABA ID) |
| `WHATSAPP_ACCESS_TOKEN` | Permanent token from step 2.3 |
| `CRON_SECRET` | Any long random string you make up — the cron and the test endpoint check it |
| `WHATSAPP_TEMPLATE_NAME` | Optional — default `humble_home_delivery_reminder` |
| `WHATSAPP_TEMPLATE_LANGUAGE` | Optional — default `en` |
| `REMINDER_EMAILS` | Optional — comma-separated recipients for the automatic reminder email. Default: `enquiry@humblehomefurniture.com,humblehome2025@gmail.com` (confirmed by Sameer, 2026-12-04). Email needs no other setup — FormSubmit, no key. |

Then **redeploy** the project (Deployments > … > Redeploy) so the
functions pick the vars up.

**Email-only setup:** if WhatsApp is never set up, the cron still
works — email alone is enough. Only `FIREBASE_SERVICE_ACCOUNT_JSON`
and `CRON_SECRET` are required for the automatic email to run.

## Step 4 — check it

1. Open the live site, then `GET /api/config` — it should say
   `cloudConfigured: true, whatsappConfigured: true,
   autoReminders: true` (or, email-only: `whatsappConfigured: false`
   but `emailConfigured: true, autoEmailReminders: true`,
   `reminderEmails: ["enquiry@humblehomefurniture.com",
   "humblehome2025@gmail.com"]`). (Before setup it says false for
   all three and the app works on localStorage.)
2. Dry run (no message sent, no secret needed for the listing):
   `GET /api/cron/reminders?dryRun=1` — lists the orders due today.
3. Send one real test (needs the secret):
   ```
   curl -X POST https://<your-vercel-domain>/api/send-test-reminder \
     -H "Authorization: Bearer <CRON_SECRET>" \
     -H "Content-Type: application/json" \
     -d '{"orderId":"HH-1001"}'
   ```
   Only a **due** order can be sent this way (reminder due today,
   not already sent). To make a test order due, use a sale date 5+
   days ago — e.g. Naveed, Invoice 1244, sale 21/11/2026, deadline
   28/11/2026, reminder due 26/11/2026.
4. Check both inboxes received the reminder email, and that
   +971 55 485 0711 received the template message (if WhatsApp is
   set up), and that the staff page shows that order as "Sent".
   A second run must NOT send it again.

## Honest limits

- Automatic sending works **only** when (a) the Firestore service
  account is in Vercel env vars, and (b) for email, nothing else is
  needed except the one-time FormSubmit activation click for any
  address that has never had a FormSubmit form (see above); for
  WhatsApp, (c) the WhatsApp credentials are in Vercel env vars,
  (d) the template is **approved by Meta**, and (e) the sender number
  is registered on the Cloud API. Until then the queue on the staff
  page stays the fallback (one tap to send).
- **No real test email has been sent yet** (2026-12-04): the email
  path is covered by unit tests with a stubbed fetch, and the live
  dry run only lists due orders. Send one real test only with
  Sameer's explicit go-ahead, to a due order.
- The email is due-day only: it never goes out on the deadline day
  itself. If the due-day send fails, only the next day is a retry.
- If one email address succeeds and the other fails, the order is
  NOT marked sent, so the next run retries both — the address that
  already got it may receive a duplicate. Both addresses are on the
  same FormSubmit activation state in practice, so this is rare.
- **Vercel Cron on the Hobby (free) plan:** Vercel allows a daily
  cron on Hobby, but if the plan ever blocks it, use an outside
  scheduler instead — e.g. cron-job.org calling
  `GET https://<domain>/api/cron/reminders` once a day at 09:00 PKT
  with header `Authorization: Bearer <CRON_SECRET>`. The endpoint
  is the same either way.
- The cron runs once a day at 09:00 PKT. A reminder whose due day
  is missed (e.g. the store was down that day) is still sent on the
  next run — due-and-unsent is the rule, not "due exactly today".
- Receipt **photos** are never sent to Firestore (1 MB document
  limit; photos can be 2 MB). They stay in the staff browser only.
  The reminder text does not need the photo.
- The staff page still has **no login**. Before the site goes live
  it MUST be protected with a team login — the orders API is
  reachable from the deployed site, same as the staff page itself.
  Do not publish it open.
